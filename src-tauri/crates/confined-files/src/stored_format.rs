//! The format number a record names, read one way by every owner, so one file never reads as newer
//! on one path and as damaged on another (`docs/architecture/detail/persistence.md` 2.1).

use std::fmt;
use std::io::{self, Read};

use serde::de::{DeserializeSeed, Deserializer, IgnoredAny, MapAccess, Visitor};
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
    number_standing(record.get(field), own)
}

/// [`format_standing`] of the number alone, for a reader that holds no whole record.
pub fn number_standing(number: Option<&Value>, own: u32) -> FormatStanding {
    let Some(number) = number else {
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
    reads_as_newer(text.as_bytes(), field, own).unwrap_or(false)
}

/// [`written_by_newer_atlas`] of what `reader` gives, holding none of it but `field`, so a file of
/// any size can be asked. Fails only when the reading does.
pub fn reads_as_newer(reader: impl Read, field: &str, own: u32) -> io::Result<bool> {
    let mut json = serde_json::Deserializer::from_reader(reader);
    match FieldOf(field).deserialize(&mut json).and_then(|found| {
        json.end()?;
        Ok(found)
    }) {
        Ok(found) => Ok(number_standing(Some(&found), own) == FormatStanding::Newer),
        Err(error) if error.is_io() => Err(error.into()),
        Err(_) => Ok(false),
    }
}

/// The value of one field of a JSON object, every other passed over; null when it has none.
struct FieldOf<'f>(&'f str);

impl<'de> DeserializeSeed<'de> for FieldOf<'_> {
    type Value = Value;

    fn deserialize<D: Deserializer<'de>>(self, deserializer: D) -> Result<Value, D::Error> {
        deserializer.deserialize_map(self)
    }
}

impl<'de> Visitor<'de> for FieldOf<'_> {
    type Value = Value;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("a JSON object")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Value, A::Error> {
        let mut found = Value::Null;
        while let Some(key) = map.next_key::<String>()? {
            if key == self.0 {
                found = map.next_value()?;
            } else {
                map.next_value::<IgnoredAny>()?;
            }
        }
        Ok(found)
    }
}

#[cfg(test)]
mod tests {
    use super::{FormatStanding, format_standing, reads_as_newer, written_by_newer_atlas};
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
            assert_eq!(
                written_by_newer_atlas(&record.to_string(), "v", 1),
                standing == FormatStanding::Newer,
                "{record}"
            );
        }
    }

    struct Fails;
    impl std::io::Read for Fails {
        fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
            Err(std::io::ErrorKind::PermissionDenied.into())
        }
    }

    #[test]
    fn only_a_whole_object_reads_as_newer_and_a_failed_read_is_no_answer() {
        assert!(written_by_newer_atlas(
            r#"{"a":{"v":0},"v":2,"b":[3]}"#,
            "v",
            1
        ));
        for other in [
            "[2]",
            "null",
            "2",
            "",
            r#"{"a":{"v":2}}"#,
            r#"{"v":2"#,
            r#"{"v":2} x"#,
        ] {
            assert!(!written_by_newer_atlas(other, "v", 1), "{other}");
        }
        assert_eq!(
            reads_as_newer(Fails, "v", 1).unwrap_err().kind(),
            std::io::ErrorKind::PermissionDenied
        );
    }
}
