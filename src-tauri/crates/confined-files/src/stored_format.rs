//! The format number a record names, read one way by every owner, so one file never reads as newer
//! on one path and as damaged on another (`docs/architecture/detail/persistence.md` 2.1).

use serde_json::Value;

/// How a record's format number compares with the one this build writes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FormatStanding {
    /// The record names no format number.
    Absent,
    Older,
    Own,
    /// Written by a newer Atlas: read, replaced and deleted by no build but a newer one.
    Newer,
    /// The field holds something other than a whole number.
    NotANumber,
}

/// `field` of `record` against `own`. A whole number written as a float (`2.0`) counts as that
/// number.
pub fn format_standing(record: &Value, field: &str, own: u32) -> FormatStanding {
    let Some(number) = record.get(field) else {
        return FormatStanding::Absent;
    };
    let order = if let Some(whole) = number.as_u64() {
        whole.cmp(&u64::from(own))
    } else if let Some(float) = number
        .as_f64()
        .filter(|float| float.fract() == 0.0 && *float >= 0.0)
    {
        match float.partial_cmp(&f64::from(own)) {
            Some(order) => order,
            None => return FormatStanding::NotANumber,
        }
    } else {
        return FormatStanding::NotANumber;
    };
    match order {
        std::cmp::Ordering::Less => FormatStanding::Older,
        std::cmp::Ordering::Equal => FormatStanding::Own,
        std::cmp::Ordering::Greater => FormatStanding::Newer,
    }
}

/// Whether `text` is a JSON object whose `field` is a format number above `own`.
pub fn written_by_newer_atlas(text: &str, field: &str, own: u32) -> bool {
    serde_json::from_str::<Value>(text)
        .is_ok_and(|record| format_standing(&record, field, own) == FormatStanding::Newer)
}

#[cfg(test)]
mod tests {
    use super::{FormatStanding, format_standing};
    use serde_json::json;

    #[test]
    fn a_format_number_reads_alike_as_an_integer_and_as_a_whole_float() {
        let cases = [
            (json!({}), FormatStanding::Absent),
            (json!({ "v": 0 }), FormatStanding::Older),
            (json!({ "v": 1 }), FormatStanding::Own),
            (json!({ "v": 1.0 }), FormatStanding::Own),
            (json!({ "v": 2 }), FormatStanding::Newer),
            (json!({ "v": 2.0 }), FormatStanding::Newer),
            (json!({ "v": 1.5 }), FormatStanding::NotANumber),
            (json!({ "v": -1 }), FormatStanding::NotANumber),
            (json!({ "v": "2" }), FormatStanding::NotANumber),
        ];
        for (record, standing) in cases {
            assert_eq!(format_standing(&record, "v", 1), standing, "{record}");
        }
    }
}
