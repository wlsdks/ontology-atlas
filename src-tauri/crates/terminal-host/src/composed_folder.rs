//! A folder as Claude Code spells it: composed letters, and no slash more than it needs.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use icu_normalizer::ComposingNormalizerBorrowed;

/// None for one that is no text.
pub(crate) fn composed(folder: &Path) -> Option<String> {
    let plain: PathBuf = folder.components().collect();
    let text = plain.to_str()?;
    Some(
        ComposingNormalizerBorrowed::new_nfc()
            .normalize(text)
            .into_owned(),
    )
}

pub(crate) fn is_the_same(one: &str, other: &OsStr) -> bool {
    composed(Path::new(one)) == composed(Path::new(other))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_spellings_of_a_folder_are_one_and_two_folders_are_two() {
        let decomposed = OsStr::new("/of/\u{1112}\u{116c}\u{1109}\u{1161}//work/");
        assert!(is_the_same("/of/\u{d68c}\u{c0ac}/work", decomposed));
        assert!(!is_the_same("/of/work", OsStr::new("/of/private")));
    }
}
