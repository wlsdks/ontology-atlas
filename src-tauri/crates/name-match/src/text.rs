//! Text as the app's matchers prepare it: NFC, then lower case, then JavaScript's whitespace rule.

use answer_format::whitespace;
use icu_normalizer::ComposingNormalizerBorrowed;

/// `String.prototype.normalize("NFC")`. Hangul arrives decomposed from macOS file names and the
/// clipboard.
pub(crate) fn nfc(value: &str) -> String {
    ComposingNormalizerBorrowed::new_nfc()
        .normalize(value)
        .into_owned()
}

/// The one preparation every name, summary, id and query passes before a comparison: NFC, lower
/// case, ends trimmed and each run of whitespace one space.
pub fn normalize_for_match(value: &str) -> String {
    whitespace::collapse_whitespace(&nfc(value).to_lowercase())
}

/// `String.prototype.trim`.
pub(crate) fn js_trim(value: &str) -> &str {
    whitespace::trim(value)
}

/// `value` as JavaScript indexes it: UTF-16 code units.
pub(crate) fn utf16(value: &str) -> Vec<u16> {
    value.encode_utf16().collect()
}

/// The first index of `needle` in `haystack`, as `indexOf` over code units; an empty needle is
/// found at 0.
pub(crate) fn index_of(haystack: &[u16], needle: &[u16]) -> Option<usize> {
    if needle.is_empty() {
        return Some(0);
    }
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decomposed_hangul_folds_to_the_composed_lower_case_form() {
        let decomposed = "\u{1112}\u{1161}\u{11ab} ABC";
        assert_eq!(normalize_for_match(decomposed), "\u{d55c} abc");
        assert_eq!(normalize_for_match("  a\t\u{a0}b\u{feff}"), "a b");
        assert_eq!(normalize_for_match("\u{85}x"), "\u{85}x");
    }

    #[test]
    fn index_of_counts_code_units() {
        let haystack = utf16("\u{1f600}ab");
        assert_eq!(index_of(&haystack, &utf16("ab")), Some(2));
        assert_eq!(index_of(&haystack, &utf16("")), Some(0));
        assert_eq!(index_of(&haystack, &utf16("abc")), None);
    }
}
