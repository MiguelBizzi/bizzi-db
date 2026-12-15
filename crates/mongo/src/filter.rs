use std::collections::BTreeMap;

use chrono::{DateTime, NaiveDate, NaiveDateTime};
use db_core::{FilterOperator, TableFilter};
use mongodb::bson::oid::ObjectId;
use mongodb::bson::{doc, Bson, DateTime as BsonDateTime, Decimal128, Document, Regex};

use crate::values::{format_editable, to_doc_value};

/// Translates grid filter clauses into one MongoDB filter. `types` maps a
/// field path to the BSON type aliases the sampler saw for it, because the
/// grid sends every value as text.
pub fn filter_document(
    filters: &[TableFilter],
    types: &BTreeMap<String, Vec<String>>,
) -> Result<Document, String> {
    let mut conditions = Vec::new();
    for filter in filters {
        let aliases = types.get(&filter.column).map(Vec::as_slice).unwrap_or(&[]);
        if let Some(condition) = condition(filter, aliases)? {
            conditions.push(condition);
        }
    }
    Ok(match conditions.len() {
        0 => Document::new(),
        1 => conditions.remove(0),
        _ => doc! { "$and": conditions },
    })
}

/// The filter `filter_document` builds, as text the shell parser reads back.
pub fn filter_text(
    filters: &[TableFilter],
    types: &BTreeMap<String, Vec<String>>,
) -> Result<String, String> {
    let document = filter_document(filters, types)?;
    Ok(format_editable(&to_doc_value(&Bson::Document(document))))
}

fn condition(filter: &TableFilter, aliases: &[String]) -> Result<Option<Document>, String> {
    let field = filter.column.as_str();
    if field.is_empty() {
        return Err("A filter needs a field name.".into());
    }
    let text = filter.value.trim();
    match filter.operator {
        // `{ field: null }` also matches documents that lack the field, which
        // is what a SQL user means by "no value".
        FilterOperator::IsNull => return Ok(Some(doc! { field: Bson::Null })),
        FilterOperator::IsNotNull => return Ok(Some(doc! { field: { "$ne": Bson::Null } })),
        _ => {}
    }
    if filter.value.is_empty() {
        return Ok(None);
    }
    Ok(match filter.operator {
        FilterOperator::Eq => Some(any_of(field, None, text, aliases)?),
        FilterOperator::Gt => Some(any_of(field, Some("$gt"), text, aliases)?),
        FilterOperator::Lt => Some(any_of(field, Some("$lt"), text, aliases)?),
        FilterOperator::Gte => Some(any_of(field, Some("$gte"), text, aliases)?),
        FilterOperator::Lte => Some(any_of(field, Some("$lte"), text, aliases)?),
        FilterOperator::NotEq => {
            let excluded = candidates(text, aliases)?
                .into_iter()
                .map(|value| doc! { field: { "$ne": value } })
                .collect();
            Some(one_or_all("$and", excluded))
        }
        FilterOperator::Like => Some(like_condition(field, &filter.value, false, aliases)),
        FilterOperator::ILike => Some(like_condition(field, &filter.value, true, aliases)),
        FilterOperator::In => {
            let mut values: Vec<Bson> = Vec::new();
            for item in split_items(text) {
                for value in candidates(item, aliases)? {
                    if !values.contains(&value) {
                        values.push(value);
                    }
                }
            }
            if values.is_empty() {
                None
            } else {
                Some(doc! { field: { "$in": values } })
            }
        }
        FilterOperator::IsNull | FilterOperator::IsNotNull => None,
    })
}

/// A field can hold several BSON types and the grid sends text, so one text
/// becomes one candidate per type the field has; a document matches when any
/// candidate does.
fn any_of(
    field: &str,
    operator: Option<&str>,
    text: &str,
    aliases: &[String],
) -> Result<Document, String> {
    let matches = candidates(text, aliases)?
        .into_iter()
        .map(|value| match operator {
            Some(op) => doc! { field: { op: value } },
            None => doc! { field: value },
        })
        .collect();
    Ok(one_or_all("$or", matches))
}

const HELPERS: [&str; 6] = [
    "ObjectId",
    "ISODate",
    "NumberInt",
    "NumberLong",
    "NumberDecimal",
    "UUID",
];

fn helper_name_before(text: &str, paren: usize) -> bool {
    let name = text[..paren].trim_end();
    let word = name.trim_end_matches(|c: char| c.is_alphanumeric() || c == '_');
    HELPERS.contains(&&name[word.len()..])
}

/// True for `ObjectId(...)` and the other shell helpers, so a literal typed
/// the way the mongo shell prints it is read as that type.
fn is_helper_call(text: &str) -> bool {
    text.ends_with(')')
        && text
            .find('(')
            .is_some_and(|open| HELPERS.contains(&text[..open].trim()))
}

/// Splits an `IN` list on commas, keeping a helper's parentheses and quoted
/// text intact so `ObjectId('a,b')` is one item.
fn split_items(text: &str) -> Vec<&str> {
    let mut items = Vec::new();
    let (mut start, mut depth, mut quote) = (0, 0usize, None::<char>);
    for (i, c) in text.char_indices() {
        match quote {
            Some(q) => {
                if c == q {
                    quote = None;
                }
            }
            None => match c {
                '\'' | '"' if depth > 0 => quote = Some(c),
                '(' if depth > 0 || helper_name_before(text, i) => depth += 1,
                ')' if depth > 0 => depth -= 1,
                ',' if depth == 0 => {
                    items.push(&text[start..i]);
                    start = i + 1;
                }
                _ => {}
            },
        }
    }
    items.push(&text[start..]);
    items
        .into_iter()
        .map(str::trim)
        .filter(|i| !i.is_empty())
        .collect()
}

fn candidates(text: &str, aliases: &[String]) -> Result<Vec<Bson>, String> {
    let has = |name: &str| aliases.iter().any(|a| a == name);
    let mut out = Vec::new();
    if is_helper_call(text) {
        out.push(super::shell::parse_value(text).map_err(|e| e.to_string())?);
        if aliases.is_empty() || has("string") {
            out.push(Bson::String(text.to_string()));
        }
        return Ok(out);
    }
    if aliases.is_empty() {
        out.extend(number(text, false));
        out.push(Bson::String(text.to_string()));
        return Ok(out);
    }
    let numeric = ["int", "long", "double"].iter().any(|n| has(n));
    if numeric || has("decimal") {
        out.extend(number(text, has("decimal") && !numeric));
    }
    if has("objectId") {
        out.extend(ObjectId::parse_str(text).ok().map(Bson::ObjectId));
    }
    if has("date") {
        out.extend(date(text).map(Bson::DateTime));
    }
    if has("bool") {
        out.extend(match text.to_ascii_lowercase().as_str() {
            "true" => Some(Bson::Boolean(true)),
            "false" => Some(Bson::Boolean(false)),
            _ => None,
        });
    }
    if has("string") || out.is_empty() {
        out.push(Bson::String(text.to_string()));
    }
    Ok(out)
}

fn number(text: &str, decimal: bool) -> Option<Bson> {
    if decimal {
        return text.parse::<Decimal128>().ok().map(Bson::Decimal128);
    }
    if let Ok(n) = text.parse::<i64>() {
        return Some(match i32::try_from(n) {
            Ok(n) => Bson::Int32(n),
            Err(_) => Bson::Int64(n),
        });
    }
    // Rust's float parser also accepts "inf" and "nan", which are words here.
    text.parse::<f64>()
        .ok()
        .filter(|n| n.is_finite())
        .map(Bson::Double)
}

fn date(text: &str) -> Option<BsonDateTime> {
    if let Ok(parsed) = DateTime::parse_from_rfc3339(text) {
        return Some(BsonDateTime::from_millis(parsed.timestamp_millis()));
    }
    let naive = NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%.f")
        .or_else(|_| NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M:%S%.f"))
        .ok()
        .or_else(|| {
            NaiveDate::parse_from_str(text, "%Y-%m-%d")
                .ok()
                .and_then(|d| d.and_hms_opt(0, 0, 0))
        })?;
    Some(BsonDateTime::from_millis(
        naive.and_utc().timestamp_millis(),
    ))
}

fn one_or_all(operator: &str, mut parts: Vec<Document>) -> Document {
    if parts.len() == 1 {
        parts.remove(0)
    } else {
        doc! { operator: parts }
    }
}

/// SQL `LIKE` as a regex, with the relational engines' rules: text without
/// `%` or `_` means "contains" (backslashes literal), otherwise it is a
/// pattern where a backslash escapes the next character. The `s` option lets
/// `.` cross newlines, as `%` does in SQL; with it a leading or trailing `.*`
/// matches whatever its anchor would, so both are dropped rather than make
/// the regex engine backtrack through them.
fn like(pattern: &str, case_insensitive: bool) -> (String, &'static str) {
    let options = if case_insensitive { "is" } else { "s" };
    if !pattern.contains(['%', '_']) {
        let mut out = String::new();
        pattern.chars().for_each(|c| push_literal(&mut out, c));
        return (out, options);
    }
    enum Token {
        Any,
        One,
        Literal(char),
    }
    let mut tokens = Vec::new();
    let mut chars = pattern.chars();
    while let Some(c) = chars.next() {
        let token = match c {
            '%' => Token::Any,
            '_' => Token::One,
            '\\' => Token::Literal(chars.next().unwrap_or('\\')),
            c => Token::Literal(c),
        };
        if matches!(token, Token::Any) && matches!(tokens.last(), Some(Token::Any)) {
            continue;
        }
        tokens.push(token);
    }
    let starts_open = matches!(tokens.first(), Some(Token::Any));
    let ends_open = matches!(tokens.last(), Some(Token::Any));
    let mut out = String::new();
    if !starts_open {
        out.push('^');
    }
    let inner = &tokens[usize::from(starts_open)..];
    let inner = if ends_open && !inner.is_empty() {
        &inner[..inner.len() - 1]
    } else {
        inner
    };
    for token in inner {
        match token {
            Token::Any => out.push_str(".*"),
            Token::One => out.push('.'),
            Token::Literal(c) => push_literal(&mut out, *c),
        }
    }
    if !ends_open {
        out.push('$');
    }
    (out, options)
}

/// A regex only matches string values, while SQL `LIKE` compares the value as
/// text, so a field that may hold numbers, ids, dates or booleans also gets a
/// stringified comparison. `null` input makes `$regexMatch` false for missing
/// fields and for objects and arrays, which `$toString` cannot convert.
fn like_condition(
    field: &str,
    pattern: &str,
    case_insensitive: bool,
    aliases: &[String],
) -> Document {
    let (regex, options) = like(pattern, case_insensitive);
    let plain = doc! {
        field: Bson::RegularExpression(Regex { pattern: regex.clone(), options: options.into() })
    };
    let scalar = [
        "int", "long", "double", "decimal", "objectId", "date", "bool",
    ];
    if !aliases.is_empty() && !aliases.iter().any(|a| scalar.contains(&a.as_str())) {
        return plain;
    }
    let path = format!("${field}");
    let stringified = doc! { "$expr": { "$regexMatch": {
        "input": { "$cond": [
            { "$in": [{ "$type": path.clone() }, scalar.to_vec()] },
            { "$toString": path },
            Bson::Null,
        ] },
        "regex": regex,
        "options": options,
    } } };
    doc! { "$or": [plain, stringified] }
}

fn push_literal(out: &mut String, c: char) {
    if "\\.+*?()|[]{}^$#-&~".contains(c) {
        out.push('\\');
    }
    out.push(c);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn filter(column: &str, operator: FilterOperator, value: &str) -> TableFilter {
        TableFilter {
            column: column.into(),
            operator,
            value: value.into(),
        }
    }

    fn types(entries: &[(&str, &[&str])]) -> BTreeMap<String, Vec<String>> {
        entries
            .iter()
            .map(|(k, v)| (k.to_string(), v.iter().map(|s| s.to_string()).collect()))
            .collect()
    }

    fn one(f: TableFilter, t: &BTreeMap<String, Vec<String>>) -> Document {
        filter_document(&[f], t).unwrap()
    }

    fn regex(pattern: &str, options: &str) -> Bson {
        Bson::RegularExpression(Regex {
            pattern: pattern.into(),
            options: options.into(),
        })
    }

    #[test]
    fn equality_uses_field_type() {
        let got = one(
            filter("age", FilterOperator::Eq, "30"),
            &types(&[("age", &["int"])]),
        );
        assert_eq!(got, doc! { "age": 30i32 });
    }

    fn plain_like(field: &str, pattern: &str, options: &str) -> Document {
        doc! { field: regex(pattern, options) }
    }

    fn stringified_like(field: &str, pattern: &str, options: &str) -> Document {
        let path = format!("${field}");
        doc! { "$expr": { "$regexMatch": {
            "input": { "$cond": [
                { "$in": [{ "$type": path.clone() }, ["int", "long", "double", "decimal", "objectId", "date", "bool"]] },
                { "$toString": path },
                Bson::Null,
            ] },
            "regex": pattern,
            "options": options,
        } } }
    }

    #[test]
    fn like_on_string_field_is_a_plain_regex() {
        let t = types(&[("name", &["string"])]);
        assert_eq!(
            one(filter("name", FilterOperator::Like, "Ad%"), &t),
            plain_like("name", "^Ad", "s")
        );
        assert_eq!(
            one(filter("name", FilterOperator::Like, "a.b_c"), &t),
            plain_like("name", "^a\\.b.c$", "s")
        );
    }

    #[test]
    fn like_without_wildcards_means_contains() {
        let t = types(&[("name", &["string"])]);
        assert_eq!(
            one(filter("name", FilterOperator::Like, "Ada"), &t),
            plain_like("name", "Ada", "s")
        );
        assert_eq!(
            one(filter("name", FilterOperator::Like, "a\\b"), &t),
            plain_like("name", "a\\\\b", "s")
        );
    }

    #[test]
    fn like_escapes_make_wildcards_literal() {
        let t = types(&[("name", &["string"])]);
        assert_eq!(
            one(filter("name", FilterOperator::Like, "50\\%%"), &t),
            plain_like("name", "^50%", "s")
        );
        assert_eq!(
            one(filter("name", FilterOperator::Like, "a\\\\b%"), &t),
            plain_like("name", "^a\\\\b", "s")
        );
    }

    #[test]
    fn like_collapses_runs_of_percent_and_drops_redundant_anchors() {
        let t = types(&[("name", &["string"])]);
        let cases = [
            ("a%%b", "^a.*b$"),
            ("%%a%%%", "a"),
            ("%", ""),
            ("%%", ""),
            ("a%_%b", "^a.*..*b$"),
            ("%_", ".$"),
            ("_%", "^."),
            ("a\\%%", "^a%"),
            ("%a\\%", "a%$"),
        ];
        for (pattern, regex) in cases {
            assert_eq!(
                one(filter("name", FilterOperator::Like, pattern), &t),
                plain_like("name", regex, "s"),
                "{pattern}"
            );
        }
    }

    #[test]
    fn ilike_is_case_insensitive() {
        let got = one(
            filter("name", FilterOperator::ILike, "%ada%"),
            &types(&[("name", &["string"])]),
        );
        assert_eq!(got, plain_like("name", "ada", "is"));
    }

    #[test]
    fn like_on_non_string_or_unknown_field_also_matches_stringified() {
        for t in [types(&[("age", &["int", "string"])]), types(&[])] {
            assert_eq!(
                one(filter("age", FilterOperator::Like, "3"), &t),
                doc! { "$or": [
                    plain_like("age", "3", "s"),
                    stringified_like("age", "3", "s"),
                ] }
            );
        }
    }

    #[test]
    fn like_of_only_percent_is_the_empty_regex_on_both_branches() {
        for pattern in ["%", "%%"] {
            for (operator, options) in [(FilterOperator::Like, "s"), (FilterOperator::ILike, "is")]
            {
                assert_eq!(
                    one(
                        filter("v", operator, pattern),
                        &types(&[("v", &["string"])])
                    ),
                    plain_like("v", "", options),
                    "{pattern} on a string field"
                );
                for t in [
                    types(&[("v", &["int", "string"])]),
                    types(&[("v", &["int"])]),
                    types(&[]),
                ] {
                    assert_eq!(
                        one(filter("v", operator, pattern), &t),
                        doc! { "$or": [
                            plain_like("v", "", options),
                            stringified_like("v", "", options),
                        ] },
                        "{pattern} with {t:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn like_with_an_empty_value_adds_no_condition() {
        for t in [
            types(&[("v", &["string"])]),
            types(&[("v", &["int", "string"])]),
            types(&[]),
        ] {
            for operator in [FilterOperator::Like, FilterOperator::ILike] {
                assert_eq!(one(filter("v", operator, ""), &t), Document::new(), "{t:?}");
            }
        }
    }

    #[test]
    fn not_equal_with_null_text_is_an_ordinary_string() {
        let got = one(
            filter("x", FilterOperator::NotEq, "null"),
            &types(&[("x", &["string"])]),
        );
        assert_eq!(got, doc! { "x": { "$ne": "null" } });
    }

    #[test]
    fn in_with_an_empty_list_is_skipped() {
        let t = types(&[]);
        assert_eq!(
            filter_document(&[filter("x", FilterOperator::In, " , ,")], &t).unwrap(),
            Document::new()
        );
    }

    #[test]
    fn in_list() {
        let got = one(
            filter("name", FilterOperator::In, "a, b"),
            &types(&[("name", &["string"])]),
        );
        assert_eq!(got, doc! { "name": { "$in": ["a", "b"] } });
    }

    #[test]
    fn in_list_types_each_element() {
        let got = one(
            filter("age", FilterOperator::In, "1, 2"),
            &types(&[("age", &["int", "string"])]),
        );
        assert_eq!(got, doc! { "age": { "$in": [1i32, "1", 2i32, "2"] } });
    }

    #[test]
    fn is_null_and_is_not_null() {
        let t = types(&[]);
        assert_eq!(
            one(filter("x", FilterOperator::IsNull, ""), &t),
            doc! { "x": Bson::Null }
        );
        assert_eq!(
            one(filter("x", FilterOperator::IsNotNull, ""), &t),
            doc! { "x": { "$ne": Bson::Null } }
        );
    }

    #[test]
    fn object_id_helper_matches_an_object_id() {
        let got = one(
            filter(
                "_id",
                FilterOperator::Eq,
                "ObjectId('65a000000000000000000002')",
            ),
            &types(&[("_id", &["objectId"])]),
        );
        assert_eq!(
            got,
            doc! { "_id": ObjectId::parse_str("65a000000000000000000002").unwrap() }
        );
    }

    #[test]
    fn iso_date_helper_is_a_date() {
        let got = one(
            filter("at", FilterOperator::Gte, "ISODate('2024-03-05T09:30:00Z')"),
            &types(&[("at", &["date"])]),
        );
        let expected = BsonDateTime::from_millis(1_709_631_000_000);
        assert_eq!(got, doc! { "at": { "$gte": expected } });
    }

    #[test]
    fn helper_text_on_a_string_field_matches_both() {
        let text = "ObjectId('65a000000000000000000002')";
        let got = one(
            filter("ref", FilterOperator::Eq, text),
            &types(&[("ref", &["string", "objectId"])]),
        );
        assert_eq!(
            got,
            doc! { "$or": [
                { "ref": ObjectId::parse_str("65a000000000000000000002").unwrap() },
                { "ref": text },
            ] }
        );
    }

    #[test]
    fn broken_helper_is_an_error() {
        let err = filter_document(
            &[filter("_id", FilterOperator::Eq, "ObjectId('zz')")],
            &types(&[("_id", &["objectId"])]),
        )
        .unwrap_err();
        assert!(err.contains("24 hex"), "{err}");
    }

    #[test]
    fn in_list_keeps_helper_calls_whole() {
        let a = "65a000000000000000000001";
        let b = "65a000000000000000000002";
        let got = one(
            filter(
                "_id",
                FilterOperator::In,
                &format!("ObjectId('{a}'), ObjectId('{b}')"),
            ),
            &types(&[("_id", &["objectId"])]),
        );
        assert_eq!(
            got,
            doc! { "_id": { "$in": [
                ObjectId::parse_str(a).unwrap(),
                ObjectId::parse_str(b).unwrap(),
            ] } }
        );
    }

    #[test]
    fn in_list_does_not_split_inside_a_quoted_helper_argument() {
        assert_eq!(
            split_items("ObjectId('a,b'), c, UUID(\"x,y\")"),
            vec!["ObjectId('a,b')", "c", "UUID(\"x,y\")"]
        );
    }

    #[test]
    fn multibyte_text_before_a_parenthesis_does_not_panic() {
        let got = one(
            filter("price", FilterOperator::In, "\u{20ac}(1), 2"),
            &types(&[("price", &["int"])]),
        );
        assert_eq!(got, doc! { "price": { "$in": ["\u{20ac}(1)", 2i32] } });
        assert_eq!(split_items("\u{20ac}(1), 2"), vec!["\u{20ac}(1)", "2"]);
    }

    #[test]
    fn helper_on_a_field_with_no_sampled_types_also_matches_the_text() {
        let text = "ObjectId('65a000000000000000000002')";
        let got = one(filter("ref", FilterOperator::Eq, text), &types(&[]));
        assert_eq!(
            got,
            doc! { "$or": [
                { "ref": ObjectId::parse_str("65a000000000000000000002").unwrap() },
                { "ref": text },
            ] }
        );
    }

    #[test]
    fn number_long_helper_on_a_long_field_is_one_candidate() {
        let got = one(
            filter("n", FilterOperator::Eq, "NumberLong(5)"),
            &types(&[("n", &["long"])]),
        );
        assert_eq!(got, doc! { "n": 5i64 });
    }

    #[test]
    fn object_id_from_hex() {
        let hex = "64b7f3a2c1d4e5f601234567";
        let got = one(
            filter("_id", FilterOperator::Eq, hex),
            &types(&[("_id", &["objectId"])]),
        );
        assert_eq!(got, doc! { "_id": ObjectId::parse_str(hex).unwrap() });
    }

    #[test]
    fn date_from_iso() {
        let got = one(
            filter("at", FilterOperator::Gte, "2024-03-05T09:30:00Z"),
            &types(&[("at", &["date"])]),
        );
        let expected = BsonDateTime::from_millis(1_709_631_000_000);
        assert_eq!(got, doc! { "at": { "$gte": expected } });
        let day = one(
            filter("at", FilterOperator::Eq, "2024-03-05"),
            &types(&[("at", &["date"])]),
        );
        assert_eq!(
            day,
            doc! { "at": BsonDateTime::from_millis(1_709_596_800_000) }
        );
    }

    #[test]
    fn bool_from_text() {
        let got = one(
            filter("active", FilterOperator::Eq, "True"),
            &types(&[("active", &["bool"])]),
        );
        assert_eq!(got, doc! { "active": true });
    }

    #[test]
    fn mixed_numeric_and_string_builds_or() {
        let got = one(
            filter("price", FilterOperator::Gt, "5"),
            &types(&[("price", &["int", "string"])]),
        );
        assert_eq!(
            got,
            doc! { "$or": [{ "price": { "$gt": 5i32 } }, { "price": { "$gt": "5" } }] }
        );
    }

    #[test]
    fn numeric_types_collapse_to_one_candidate() {
        let got = one(
            filter("n", FilterOperator::Gt, "5"),
            &types(&[("n", &["int", "double", "long"])]),
        );
        assert_eq!(got, doc! { "n": { "$gt": 5i32 } });
    }

    #[test]
    fn number_width_follows_the_text() {
        let t = types(&[("n", &["long"])]);
        assert_eq!(
            one(filter("n", FilterOperator::Eq, "5000000000"), &t),
            doc! { "n": 5_000_000_000i64 }
        );
        assert_eq!(
            one(filter("n", FilterOperator::Eq, "1.5"), &t),
            doc! { "n": 1.5f64 }
        );
    }

    #[test]
    fn decimal_only_field_uses_decimal128() {
        let got = one(
            filter("balance", FilterOperator::Gt, "12.50"),
            &types(&[("balance", &["decimal"])]),
        );
        assert_eq!(
            got,
            doc! { "balance": { "$gt": "12.50".parse::<Decimal128>().unwrap() } }
        );
    }

    #[test]
    fn unknown_types_are_string_plus_number() {
        let t = types(&[]);
        assert_eq!(
            one(filter("age", FilterOperator::Eq, "30"), &t),
            doc! { "$or": [{ "age": 30i32 }, { "age": "30" }] }
        );
        assert_eq!(
            one(filter("name", FilterOperator::Eq, "Ada"), &t),
            doc! { "name": "Ada" }
        );
        assert_eq!(
            one(filter("name", FilterOperator::Eq, "nan"), &t),
            doc! { "name": "nan" }
        );
    }

    #[test]
    fn not_equal_excludes_every_candidate() {
        let got = one(
            filter("age", FilterOperator::NotEq, "30"),
            &types(&[("age", &["int", "string"])]),
        );
        assert_eq!(
            got,
            doc! { "$and": [{ "age": { "$ne": 30i32 } }, { "age": { "$ne": "30" } }] }
        );
    }

    #[test]
    fn unparseable_text_falls_back_to_string() {
        let got = one(
            filter("age", FilterOperator::Eq, "abc"),
            &types(&[("age", &["int"])]),
        );
        assert_eq!(got, doc! { "age": "abc" });
    }

    #[test]
    fn clauses_combine_with_and() {
        let t = types(&[("age", &["int"])]);
        let got = filter_document(
            &[
                filter("age", FilterOperator::Gt, "1"),
                filter("name", FilterOperator::Eq, "Ada"),
                filter("skipped", FilterOperator::Eq, ""),
            ],
            &t,
        )
        .unwrap();
        assert_eq!(
            got,
            doc! { "$and": [{ "age": { "$gt": 1i32 } }, { "name": "Ada" }] }
        );
        assert_eq!(filter_document(&[], &t).unwrap(), Document::new());
    }

    #[test]
    fn dotted_path_kept_verbatim() {
        let got = one(
            filter("address.city", FilterOperator::Eq, "Paris"),
            &types(&[("address.city", &["string"])]),
        );
        assert_eq!(got, doc! { "address.city": "Paris" });
    }

    #[test]
    fn filter_text_reads_back_as_the_same_filter() {
        let t = types(&[
            ("_id", &["objectId"]),
            ("age", &["long"]),
            ("joined", &["date"]),
            ("name", &["string"]),
        ]);
        let filters = [
            filter("_id", FilterOperator::Eq, "65a000000000000000000001"),
            filter("age", FilterOperator::Gte, "30"),
            filter("joined", FilterOperator::Lt, "2024-01-01"),
            filter("name", FilterOperator::Like, "Ad%"),
        ];
        let text = filter_text(&filters, &t).unwrap();
        assert_eq!(
            crate::values::parse_editable(&text).unwrap(),
            filter_document(&filters, &t).unwrap()
        );
        assert_eq!(filter_text(&[], &t).unwrap(), "{}");
    }
}
