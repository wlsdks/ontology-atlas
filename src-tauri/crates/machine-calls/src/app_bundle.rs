//! An app by the folder it is packed in. The one place that draws an app's icon, for every feature that
//! shows one: which app may be asked for is its caller's to say.

use std::path::Path;

const LONGEST_ID: usize = 255;

/// The bundle identifier `app` gives itself, as it writes it: 1..=255 of `[A-Za-z0-9._-]`. `None` for a
/// folder that is no app, and on every system but macOS.
pub fn identifier(app: &Path) -> Option<String> {
    #[cfg(target_os = "macos")]
    let told = crate::macos::app_bundle::identifier(app);
    #[cfg(not(target_os = "macos"))]
    let told = {
        let _ = app;
        None::<String>
    };
    told.filter(|id| is_identifier(id))
}

/// A PNG of 64 pixels each way; `None` on every system but macOS.
pub fn icon(app: &Path) -> Option<Vec<u8>> {
    #[cfg(target_os = "macos")]
    return crate::macos::app_bundle::icon(app);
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

    #[cfg(target_os = "macos")]
    #[test]
    fn an_app_of_macos_tells_its_identifier_and_its_icon() {
        let calculator = Path::new("/System/Applications/Calculator.app");
        assert_eq!(
            identifier(calculator).as_deref(),
            Some("com.apple.calculator")
        );
        assert_eq!(identifier(Path::new("/System/Applications/None.app")), None);
        let icon = icon(calculator).expect("an icon");
        assert!(icon.starts_with(b"\x89PNG"));
        let side = |at: usize| u32::from_be_bytes(icon[at..at + 4].try_into().expect("four"));
        assert_eq!((side(16), side(20)), (64, 64));
    }
}
