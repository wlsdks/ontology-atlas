//! The apps that run, as macOS itself holds them: no file of an app is opened, so an app outside
//! Applications raises no question about its folder.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

const LONGEST_ID: usize = 255;

/// The bundle identifier of each, 1..=255 of `[A-Za-z0-9._-]`, by the folder it runs from. None on every
/// system but macOS.
pub fn identifiers() -> HashMap<PathBuf, String> {
    #[cfg(target_os = "macos")]
    let told = crate::macos::running_app::identifiers();
    #[cfg(not(target_os = "macos"))]
    let told = HashMap::<PathBuf, String>::new();
    told.into_iter()
        .filter(|(_, id)| is_identifier(id))
        .collect()
}

/// The icon of the one that runs from the folder `app`, as a PNG of 64 pixels each way.
pub fn icon(app: &Path) -> Option<Vec<u8>> {
    #[cfg(target_os = "macos")]
    return crate::macos::running_app::icon(app);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        None
    }
}

fn is_identifier(text: &str) -> bool {
    let is_one = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_');
    (1..=LONGEST_ID).contains(&text.len()) && text.bytes().all(is_one)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_identifier_is_one_short_word_of_plain_letters() {
        assert!(is_identifier("com.example.Some-App_2"));
        for text in ["", "com.example.app\n", "../notes", &"a".repeat(256)] {
            assert!(!is_identifier(text), "{text:?}");
        }
    }

    /// The Finder runs wherever a person is signed in; an app that does not run tells nothing, though its
    /// folder is there.
    #[cfg(target_os = "macos")]
    #[test]
    fn only_an_app_that_runs_tells_its_identifier_and_its_icon() {
        let finder = Path::new("/System/Library/CoreServices/Finder.app");
        let running = identifiers();
        assert_eq!(
            running.get(finder).map(String::as_str),
            Some("com.apple.finder")
        );
        let drawn = icon(finder).expect("an icon");
        assert!(drawn.starts_with(b"\x89PNG"));
        let dormant = Path::new("/System/Library/CoreServices/Applications/About This Mac.app");
        assert_eq!((running.get(dormant), icon(dormant)), (None, None));
    }
}
