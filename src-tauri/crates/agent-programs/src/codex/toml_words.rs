//! A value as one line of TOML, which is how Codex reads what an option gives it.

use serde_json::{Map, Value};

/// `None` where TOML has no word for a part of it.
pub(super) fn value(of: &Value) -> Option<String> {
    Some(match of {
        Value::Null => return None,
        Value::Bool(_) | Value::Number(_) => of.to_string(),
        Value::String(text) => string(text),
        Value::Array(all) => {
            let all: Vec<String> = all.iter().map(value).collect::<Option<_>>()?;
            format!("[{}]", all.join(","))
        }
        Value::Object(all) => table(all)?,
    })
}

fn table(all: &Map<String, Value>) -> Option<String> {
    let all = all
        .iter()
        .map(|(name, one)| Some(format!("{}={}", key(name), value(one)?)));
    let all: Vec<String> = all.collect::<Option<_>>()?;
    Some(format!("{{{}}}", all.join(",")))
}

pub(super) fn key(name: &str) -> String {
    string(name)
}

/// The escapes of JSON are those of TOML, which wants one more letter escaped.
fn string(text: &str) -> String {
    Value::from(text).to_string().replace('\u{7f}', "\\u007F")
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_reader_of_toml_reads_back_what_was_meant() {
        let odd = "a\"b\\c\n\t\u{1}\u{7f}'{}=#한\u{1f600}";
        let meant = json!({
            odd: [odd, 7, true, { "a.b": odd }], "none": [], "empty": {}
        });
        let written = format!("it={}", value(&meant).unwrap());
        assert!(!written.contains('\n'));
        let read: toml::Table = toml::from_str(&written).unwrap();
        assert_eq!(serde_json::to_value(&read["it"]).unwrap(), meant);
        assert!(value(&json!([null])).is_none());
    }
}
