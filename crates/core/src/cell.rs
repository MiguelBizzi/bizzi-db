use serde_json::Value;

/// The largest integer JavaScript holds exactly, `2^53 - 1`.
const MAX_SAFE_INTEGER: i128 = (1 << 53) - 1;

/// An integer cell: a number, or its digits when the window would round the number.
pub fn integer_json(value: impl Into<i128>) -> Value {
    let value = value.into();
    match i64::try_from(value) {
        Ok(number) if value.abs() <= MAX_SAFE_INTEGER => Value::from(number),
        _ => Value::from(value.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn integers_past_the_safe_range_are_digits() {
        assert_eq!(integer_json(-7), json!(-7));
        assert_eq!(
            integer_json(9_007_199_254_740_991_i64),
            json!(9_007_199_254_740_991_i64)
        );
        assert_eq!(
            integer_json(9_007_199_254_740_992_i64),
            json!("9007199254740992")
        );
        assert_eq!(integer_json(i64::MIN), json!("-9223372036854775808"));
        assert_eq!(integer_json(u64::MAX), json!("18446744073709551615"));
    }
}
