//! The address in what `claude auth status` printed, by one rule for every place that shows one.

use serde::Deserialize;
use serde::de::DeserializeOwned;

/// An address is no longer than this, whatever a tool says.
const LONGEST_ADDRESS: usize = 320;

#[derive(Deserialize)]
struct Named {
    email: Option<String>,
}

/// None where the tool names no address, or something that only looks like one.
pub(super) fn address_in(told: &str) -> Option<String> {
    let Named { email } = first_object(told)?;
    email.filter(|address| is_an_address(address))
}

/// The answer in `told`. An alias may print a line of its own first.
pub(super) fn first_object<T: DeserializeOwned>(told: &str) -> Option<T> {
    let object = told.get(told.find('{')?..)?;
    let mut objects = serde_json::Deserializer::from_str(object).into_iter();
    objects.next()?.ok()
}

fn is_an_address(text: &str) -> bool {
    let is_odd = |letter: char| {
        letter.is_control()
            || letter.is_whitespace()
            || matches!(letter, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}')
    };
    text.contains('@') && text.len() <= LONGEST_ADDRESS && !text.contains(is_odd)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_is_taken_only_where_it_is_one() {
        let named = |email: &str| address_in(&format!("hello\n{{\"email\": {email}}}\nbye"));
        assert_eq!(
            named(r#""sam@x.example""#).as_deref(),
            Some("sam@x.example")
        );
        let long = format!("\"{}@x\"", "a".repeat(LONGEST_ADDRESS));
        for odd in [
            "null",
            "7",
            r#""sam""#,
            r#""sam @x""#,
            "\"sam@x\u{202e}\"",
            "\"sam@x\\u0007\"",
            &long,
        ] {
            assert_eq!(named(odd), None, "{odd:?}");
        }
        for told in ["", "{", "sam@x.example"] {
            assert_eq!(address_in(told), None, "{told:?}");
        }
    }
}
