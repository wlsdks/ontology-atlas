//! The address in what `claude auth status` printed, by one rule for every place that shows one.

use std::path::Path;

use serde::Deserialize;
use serde::de::DeserializeOwned;

/// An address is no longer than this, whatever a tool says.
const LONGEST_ADDRESS: usize = 320;

#[derive(Deserialize)]
struct Named {
    email: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Used {
    config_directory: Option<String>,
}

/// The address of the sign-in in `folder`. None also where the tool does not say that it used that
/// folder: a script by its name may have named another one.
pub fn address_in_folder(told: &str, folder: &Path) -> Option<String> {
    let used = first_object::<Used>(told)?.config_directory?;
    #[cfg(target_os = "macos")]
    let is_the_same = crate::composed_folder::is_the_same(&used, folder.as_os_str());
    #[cfg(not(target_os = "macos"))]
    let is_the_same = Path::new(&used) == folder;
    is_the_same.then(|| address_in(told)).flatten()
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

    #[test]
    fn a_folder_s_address_is_taken_only_from_that_folder() {
        let from = |used: &str| {
            let told = format!(r#"{{"email": "sam@x.example"{used}}}"#);
            address_in_folder(&told, Path::new("/of/atlas"))
        };
        let of_atlas = r#", "configDirectory": "/of/atlas/""#;
        assert_eq!(from(of_atlas).as_deref(), Some("sam@x.example"));
        assert_eq!(from(r#", "configDirectory": "/of/private""#), None);
        assert_eq!(from(""), None);
    }
}
