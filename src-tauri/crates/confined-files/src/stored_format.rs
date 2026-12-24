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
    let found = field_of(reader, field)?;
    Ok(number_standing(found.as_ref(), own) == FormatStanding::Newer)
}

/// `field` of the JSON object `reader` gives, holding none of the rest; `None` when it gives none.
fn field_of(reader: impl Read, field: &str) -> io::Result<Option<Value>> {
    let mut json = serde_json::Deserializer::from_reader(reader);
    match FieldOf(field)
        .deserialize(&mut json)
        .and_then(|found| json.end().map(|()| found))
    {
        Ok(found) => Ok(Some(found)),
        Err(error) if error.is_io() => Err(error.into()),
        Err(_) => Ok(None),
    }
}

/// How a format named by a tag, `<family>/v<number>`, compares with `own`, the tag this build
/// writes. Another family is no number of this one.
pub fn tag_standing(tag: &str, own: &str) -> FormatStanding {
    let (Some((family, number)), Some((own_family, own_number))) = (split_tag(tag), split_tag(own))
    else {
        return FormatStanding::NotANumber;
    };
    if family != own_family {
        return FormatStanding::NotANumber;
    }
    match number.cmp(&own_number) {
        std::cmp::Ordering::Less => FormatStanding::Older,
        std::cmp::Ordering::Equal => FormatStanding::Own,
        std::cmp::Ordering::Greater => FormatStanding::Newer,
    }
}

fn split_tag(tag: &str) -> Option<(&str, u32)> {
    let (family, number) = tag.rsplit_once("/v")?;
    let is_plain = number.bytes().all(|byte| byte.is_ascii_digit());
    Some((family, number.parse().ok().filter(|_| is_plain)?))
}

/// Whether `text` is a JSON object whose `field` is a tag above `own`.
pub fn json_tag_is_newer(text: &str, field: &str, own: &str) -> bool {
    reads_as_newer_tag(text.as_bytes(), field, own).unwrap_or(false)
}

/// [`json_tag_is_newer`] of what `reader` gives, as [`reads_as_newer`] asks a number.
pub fn reads_as_newer_tag(reader: impl Read, field: &str, own: &str) -> io::Result<bool> {
    let found = field_of(reader, field)?;
    let tag = found.as_ref().and_then(Value::as_str);
    Ok(tag.is_some_and(|tag| tag_standing(tag, own) == FormatStanding::Newer))
}

/// Whether the frontmatter of `markdown` names a tag above `own` in `field`, whatever else a newer
/// format holds there.
pub fn frontmatter_tag_is_newer(markdown: &str, field: &str, own: &str) -> bool {
    let mut lines = markdown.lines();
    if lines.next() != Some("---") {
        return false;
    }
    lines
        .take_while(|line| *line != "---")
        .filter_map(|line| line.strip_prefix(field)?.strip_prefix(':'))
        .any(|tag| tag_standing(tag.trim().trim_matches('"'), own) == FormatStanding::Newer)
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
    use super::{
        FormatStanding, format_standing, frontmatter_tag_is_newer, json_tag_is_newer,
        reads_as_newer, tag_standing, written_by_newer_atlas,
    };
    use serde_json::json;

    #[test]
    fn half_an_emoji_in_a_newer_record_does_not_hide_that_it_is_newer() {
        let newer = r#"{"note":"cut \ud83d","v":2}"#;
        assert!(written_by_newer_atlas(newer, "v", 1));
    }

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

    #[test]
    fn a_tag_is_newer_only_by_a_larger_number_of_its_own_family() {
        for (tag, standing) in [
            ("atlas-analysis/v1", FormatStanding::Older),
            ("atlas-analysis/v2", FormatStanding::Own),
            ("atlas-analysis/v10", FormatStanding::Newer),
            ("another/v3", FormatStanding::NotANumber),
            ("atlas-analysis/v+3", FormatStanding::NotANumber),
            ("atlas-analysis/v", FormatStanding::NotANumber),
            ("atlas-analysis", FormatStanding::NotANumber),
        ] {
            assert_eq!(tag_standing(tag, "atlas-analysis/v2"), standing, "{tag}");
        }
        let json = |text| json_tag_is_newer(text, "schema", "a/v1");
        assert!(json(r#"{"items":[],"schema":"a/v2"}"#));
        assert!(!json(r#"{"items":{"schema":"a/v2"}}"#));
        assert!(!json(r#"{"schema":"a/v2""#));
        let markdown = |text| frontmatter_tag_is_newer(text, "schema", "a/v1");
        assert!(markdown("---\r\nid: 1\r\nschema: \"a/v2\"\r\n---\r\n"));
        assert!(markdown("---\nnested:\n  - 1\nschema: a/v2\n---\n"));
        assert!(!markdown("---\nid: 1\n---\nschema: \"a/v2\"\n"));
        assert!(!markdown("schema: \"a/v2\"\n"));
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
