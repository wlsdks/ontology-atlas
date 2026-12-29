//! An app by the folder it is packed in. The one place that draws an app's icon, for every feature that
//! shows one: which app may be asked for is its caller's to say.

use std::path::Path;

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

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn an_app_of_macos_has_an_icon() {
        let calculator = Path::new("/System/Applications/Calculator.app");
        let icon = icon(calculator).expect("an icon");
        assert!(icon.starts_with(b"\x89PNG"));
        let side = |at: usize| u32::from_be_bytes(icon[at..at + 4].try_into().expect("four"));
        assert_eq!((side(16), side(20)), (64, 64));
    }
}
