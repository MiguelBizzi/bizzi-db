//! The MongoDB counterpart of `db_core::statement_risks`. Every command is
//! read, also those after one that does not parse.

use db_core::{push_risk, RiskKind, StatementRisk};
use mongodb::bson::{Bson, Document};

use crate::run::Utf16ToBytes;
use crate::shell::{parse_command, Method, ShellCommand};
use crate::split::split_ranges;

pub(crate) fn statement_risks(text: &str) -> Vec<StatementRisk> {
    let mut bytes = Utf16ToBytes::new(text);
    let mut risks = Vec::new();
    for range in split_ranges(text) {
        let statement = &text[bytes.at(range.start)..bytes.at(range.end)];
        let Ok(command) = parse_command(statement) else {
            continue;
        };
        let Some((kind, object)) = command_risk(&command) else {
            continue;
        };
        if !push_risk(&mut risks, kind, statement, object) {
            break;
        }
    }
    risks
}

type Risk<'a> = (RiskKind, Option<&'a str>);

fn command_risk(command: &ShellCommand) -> Option<Risk<'_>> {
    let (collection, method, args) = match command {
        ShellCommand::RunCommand { command, .. } => return server_command_risk(command),
        ShellCommand::Collection {
            collection,
            method,
            args,
            ..
        } => (collection, method, args),
        _ => return None,
    };
    let every_document =
        || matches!(args.first(), Some(Bson::Document(filter)) if filter.is_empty());
    match method {
        Method::DeleteMany if every_document() => Some((RiskKind::DeleteAll, None)),
        Method::UpdateMany if every_document() => Some((RiskKind::UpdateAll, None)),
        Method::Drop => Some((RiskKind::Drop, Some(collection))),
        Method::DropIndex => Some((RiskKind::Drop, args.first().and_then(Bson::as_str))),
        _ => None,
    }
}

/// The server takes the first key as the command name.
fn server_command_risk(command: &Document) -> Option<Risk<'_>> {
    let (name, target) = command.iter().next()?;
    let dropped = |object| Some((RiskKind::Drop, object));
    match name.as_str() {
        "drop" | "dropUser" | "dropRole" => dropped(target.as_str()),
        "dropDatabase" | "dropAllUsersFromDatabase" | "dropAllRolesFromDatabase" => dropped(None),
        // `deleteIndexes` is the old name, which servers still accept.
        "dropIndexes" | "deleteIndexes" => dropped(command.get_str("index").ok()),
        "dropSearchIndex" => dropped(command.get_str("name").ok()),
        "renameCollection" if is_on(command.get("dropTarget")) => dropped(
            command
                .get_str("to")
                .ok()
                .and_then(|to| Some(to.split_once('.')?.1)),
        ),
        "delete"
            if any_entry_matches_all(command, "deletes", |entry| {
                number(entry.get("limit")) == Some(0.0)
            }) =>
        {
            Some((RiskKind::DeleteAll, None))
        }
        "update"
            if any_entry_matches_all(command, "updates", |entry| is_on(entry.get("multi"))) =>
        {
            Some((RiskKind::UpdateAll, None))
        }
        _ => None,
    }
}

/// Whether a write command has an entry with an empty `q` that is not limited
/// to one document.
fn any_entry_matches_all(
    command: &Document,
    entries: &str,
    reaches_many: impl Fn(&Document) -> bool,
) -> bool {
    command.get_array(entries).is_ok_and(|entries| {
        entries.iter().filter_map(Bson::as_document).any(|entry| {
            let unfiltered = match entry.get("q") {
                None => true,
                Some(q) => q.as_document().is_some_and(Document::is_empty),
            };
            unfiltered && reaches_many(entry)
        })
    })
}

fn number(value: Option<&Bson>) -> Option<f64> {
    match value? {
        Bson::Int32(n) => Some(f64::from(*n)),
        Bson::Int64(n) => Some(*n as f64),
        Bson::Double(n) => Some(*n),
        _ => None,
    }
}

fn is_on(value: Option<&Bson>) -> bool {
    matches!(value, Some(Bson::Boolean(true))) || number(value).is_some_and(|n| n != 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use db_core::RiskKind::{self, DeleteAll, Drop, UpdateAll};

    fn found(text: &str) -> Vec<(RiskKind, Option<String>)> {
        statement_risks(text)
            .into_iter()
            .map(|risk| (risk.kind, risk.object))
            .collect()
    }

    fn assert_one(text: &str, kind: RiskKind, object: Option<&str>) {
        assert_eq!(found(text), [(kind, object.map(String::from))], "{text}");
    }

    fn assert_none(texts: &[&str]) {
        for text in texts {
            assert_eq!(found(text), [], "{text}");
        }
    }

    #[test]
    fn warns_on_delete_and_update_of_every_document() {
        assert_one("db.a.deleteMany({})", DeleteAll, None);
        assert_one("db.a.updateMany({}, {$set: {x: 1}})", UpdateAll, None);
        assert_one("db.getCollection('a').deleteMany({ }, {})", DeleteAll, None);
        assert_none(&[
            "db.a.find({})",
            "db.a.deleteOne({})",
            "db.a.deleteMany({x: 1})",
            "db.a.updateOne({}, {$set: {x: 1}})",
            "db.a.updateMany({x: 1}, {$set: {x: 1}})",
            "db.a.replaceOne({}, {x: 1})",
            "db.a.aggregate([{$out: \"b\"}])",
            "db.a.aggregate([{$merge: \"b\"}])",
            "// db.a.drop()",
            "db.a.find({q: \"db.a.drop()\"})",
        ]);
    }

    #[test]
    fn ignores_text_the_shell_does_not_parse() {
        assert_none(&[
            "",
            "drop everything",
            "db.a.deleteMany()",
            "db.a.remove({})",
            "db.a.dropIndexes()",
            "db.dropDatabase()",
        ]);
    }

    #[test]
    fn warns_on_drops() {
        assert_one("db.a.drop()", Drop, Some("a"));
        assert_one("db[\"order items\"].drop()", Drop, Some("order items"));
        assert_one("db.runCommand({drop: \"a\"})", Drop, Some("a"));
        assert_one("db.a.dropIndex(\"i\")", Drop, Some("i"));
        assert_one("db.a.dropIndex({x: 1})", Drop, None);
        assert_one("db.runCommand({dropDatabase: 1})", Drop, None);
        assert_one("db.adminCommand(\"dropDatabase\")", Drop, None);
        assert_one(
            "db.runCommand({dropIndexes: \"a\", index: \"i\"})",
            Drop,
            Some("i"),
        );
        assert_one(
            "db.runCommand({deleteIndexes: \"a\", index: \"*\"})",
            Drop,
            Some("*"),
        );
        assert_one(
            "db.runCommand({dropIndexes: \"a\", index: [\"i\", \"j\"]})",
            Drop,
            None,
        );
        assert_one("db.runCommand({dropUser: \"u\"})", Drop, Some("u"));
        assert_one("db.runCommand({dropRole: \"r\"})", Drop, Some("r"));
        assert_one("db.runCommand({dropAllUsersFromDatabase: 1})", Drop, None);
        assert_one("db.runCommand({dropAllRolesFromDatabase: 1})", Drop, None);
        assert_one(
            "db.runCommand({dropSearchIndex: \"a\", name: \"s\"})",
            Drop,
            Some("s"),
        );
        assert_one(
            "db.adminCommand({renameCollection: \"shop.a\", to: \"shop.b.c\", dropTarget: true})",
            Drop,
            Some("b.c"),
        );
        assert_none(&[
            "db.adminCommand({renameCollection: \"shop.a\", to: \"shop.b\"})",
            "db.runCommand({ping: 1})",
            "db.runCommand({find: \"a\", drop: \"a\"})",
        ]);
    }

    #[test]
    fn warns_on_write_commands_that_match_every_document() {
        assert_one(
            "db.runCommand({delete: \"a\", deletes: [{q: {x: 1}, limit: 0}, {q: {}, limit: 0}]})",
            DeleteAll,
            None,
        );
        assert_one(
            "db.runCommand({delete: \"a\", deletes: [{limit: NumberLong(0)}]})",
            DeleteAll,
            None,
        );
        assert_one(
            "db.runCommand({update: \"a\", updates: [{q: {}, u: {$set: {x: 1}}, multi: true}]})",
            UpdateAll,
            None,
        );
        assert_none(&[
            "db.runCommand({delete: \"a\", deletes: [{q: {}, limit: 1}]})",
            "db.runCommand({delete: \"a\", deletes: [{q: {x: 1}, limit: 0}]})",
            "db.runCommand({delete: \"a\", deletes: []})",
            "db.runCommand({update: \"a\", updates: [{q: {}, u: {x: 1}}]})",
            "db.runCommand({update: \"a\", updates: [{q: {x: 1}, u: {x: 1}, multi: true}]})",
        ]);
    }

    #[test]
    fn reads_every_command_and_keeps_its_trimmed_text() {
        let text = "// 😀\n  db.a.drop() ;\ndb.a.bogus()\n\ndb.b\n  .deleteMany({})\n";
        let sql: Vec<String> = statement_risks(text).into_iter().map(|r| r.sql).collect();
        assert_eq!(sql, ["db.a.drop()", "db.b\n  .deleteMany({})"]);
    }

    #[test]
    fn caps_the_list_and_each_text() {
        assert_eq!(statement_risks(&"db.a.drop();".repeat(150)).len(), 100);

        let name = "é".repeat(3000);
        let risk = statement_risks(&format!("db[\"{name}\"].drop()")).remove(0);
        for text in [risk.sql, risk.object.unwrap()] {
            assert_eq!(text.chars().count(), 2000);
            assert!(text.ends_with('…'));
        }
    }
}
