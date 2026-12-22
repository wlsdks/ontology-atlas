//! Text as `find_evidence` compares it: in lower case and in one Unicode form, so a Korean title
//! typed on one machine (NFC) is found in a note pasted from another (macOS file names are NFD);
//! and the terms two titles are compared by when a search looks for a near duplicate.

use std::borrow::Cow;

use std::collections::HashSet;

use icu_normalizer::ComposingNormalizerBorrowed;

/// `text` in lower case and NFC. ASCII text with no capital is returned as it is.
pub(crate) fn folded(text: &str) -> Cow<'_, str> {
    if text.is_ascii() && !text.bytes().any(|byte| byte.is_ascii_uppercase()) {
        return Cow::Borrowed(text);
    }
    let (lowered, is_stable) = lowercase_noting_stability(text);
    if is_stable {
        return Cow::Owned(lowered);
    }
    match ComposingNormalizerBorrowed::new_nfc().normalize(&lowered) {
        Cow::Borrowed(_) => Cow::Owned(lowered),
        Cow::Owned(normalized) => Cow::Owned(normalized),
    }
}

/// `text.to_lowercase()`, in one O(n) pass that copies ASCII runs and caseless scripts as they
/// are. Only `Σ` lowers by its neighbours, so a text holding one is lowered whole the standard way.
pub(crate) fn lowercase(text: &str) -> String {
    lowercase_noting_stability(text).0
}

/// [`lowercase`], and whether every character of the answer [`is_nfc_stable`].
fn lowercase_noting_stability(text: &str) -> (String, bool) {
    if text.contains('Σ') {
        let lowered = text.to_lowercase();
        let is_stable = lowered.chars().all(is_nfc_stable);
        return (lowered, is_stable);
    }
    let mut is_stable = true;
    let mut lowered = String::with_capacity(text.len());
    let mut rest = text;
    while !rest.is_empty() {
        let ascii_end = ascii_prefix_length(rest.as_bytes());
        let (ascii, tail) = rest.split_at(ascii_end);
        let start = lowered.len();
        lowered.push_str(ascii);
        if let Some(run) = lowered.get_mut(start..) {
            run.make_ascii_lowercase();
        }
        let other_end = tail
            .bytes()
            .position(|byte| byte.is_ascii())
            .unwrap_or(tail.len());
        let (other, after) = tail.split_at(other_end);
        // Caseless characters are copied a run at a time.
        let mut copied_to = 0;
        for (place, character) in other.char_indices() {
            if is_caseless(character) {
                is_stable &= is_nfc_stable(character);
                continue;
            }
            lowered.push_str(other.get(copied_to..place).unwrap_or_default());
            for lower in character.to_lowercase() {
                is_stable &= is_nfc_stable(lower);
                lowered.push(lower);
            }
            copied_to = place + character.len_utf8();
        }
        lowered.push_str(other.get(copied_to..).unwrap_or_default());
        rest = after;
    }
    (lowered, is_stable)
}

/// How many bytes at the start of `bytes` are ASCII: whole 16-byte blocks first, which
/// `<[u8]>::is_ascii` checks a word at a time, then byte by byte in the block that ends the run.
fn ascii_prefix_length(bytes: &[u8]) -> usize {
    let (blocks, _) = bytes.as_chunks::<ASCII_BLOCK>();
    let whole_blocks = blocks.iter().take_while(|block| block.is_ascii()).count();
    let checked = whole_blocks * ASCII_BLOCK;
    let rest = bytes.get(checked..).unwrap_or_default();
    checked
        + rest
            .iter()
            .position(|byte| !byte.is_ascii())
            .unwrap_or(rest.len())
}

const ASCII_BLOCK: usize = 16;

/// `char::is_alphanumeric`, answering Hangul syllables and the main Han block, all letters, from
/// their ranges before the standard library's table search.
pub(crate) fn is_letter_or_digit(character: char) -> bool {
    matches!(u32::from(character), 0xAC00..=0xD7A3 | 0x4E00..=0x9FFF) || character.is_alphanumeric()
}

/// Whether NFC leaves any text made only of such characters as it is: each has combining class 0,
/// is its own NFC, and is the second part of no canonical decomposition, so none recombines.
fn is_nfc_stable(character: char) -> bool {
    matches!(
        u32::from(character),
        0..=0x02FF | 0x4E00..=0x9FFF | 0xAC00..=0xD7A3
    )
}

/// Whether `character` sits in a block with no case at all: Hangul, kana and Han.
fn is_caseless(character: char) -> bool {
    matches!(
        u32::from(character),
        0x1100..=0x11FF | 0x3040..=0x30FF | 0x3130..=0x318F | 0x4E00..=0x9FFF | 0xAC00..=0xD7A3
    )
}

/// The words of folded text: runs of letters and digits of any script.
pub(crate) fn words(folded: &str) -> impl Iterator<Item = &str> {
    folded
        .split(|character: char| !is_letter_or_digit(character))
        .filter(|word| !word.is_empty())
}

/// Whether `character` belongs to a script written without a space between its words, or with
/// particles joined to them: Hangul, kana and Han. A word there is not a run between spaces, so
/// such a run is compared by the pairs of characters it holds.
fn is_unspaced_script(character: char) -> bool {
    matches!(
        u32::from(character),
        0x1100..=0x11FF // Hangul jamo
            | 0x3040..=0x30FF // Hiragana and Katakana
            | 0x3130..=0x318F // Hangul compatibility jamo
            | 0x3400..=0x4DBF // Han extension A
            | 0x4E00..=0x9FFF // Han
            | 0xAC00..=0xD7AF // Hangul syllables
            | 0xF900..=0xFAFF // Han compatibility
            | 0x20000..=0x3134F // Han extensions B to G
    )
}

/// The terms of a title, each once, folded to lower case and NFC. A run of letters and digits in
/// a spaced script is one term when it is at least two characters long. A run in Hangul, kana or Han gives every
/// two characters that stand together, and a character that stands alone, so a Korean title and
/// the same title with a particle added share three of their terms where splitting on spaces
/// shared one.
pub fn title_terms(text: &str) -> HashSet<String> {
    let lowered = folded(text);
    let mut terms = HashSet::new();
    let mut run: Vec<char> = Vec::new();
    let mut run_unspaced = false;
    let mut close = |run: &mut Vec<char>, unspaced: bool| {
        if unspaced {
            if let [only] = run.as_slice() {
                terms.insert(only.to_string());
            }
            for pair in run.windows(2) {
                terms.insert(pair.iter().collect());
            }
        } else if run.len() >= 2 {
            terms.insert(run.iter().collect());
        }
        run.clear();
    };
    for character in lowered.chars() {
        if !is_letter_or_digit(character) {
            close(&mut run, run_unspaced);
            continue;
        }
        let unspaced = is_unspaced_script(character);
        if unspaced != run_unspaced {
            close(&mut run, run_unspaced);
            run_unspaced = unspaced;
        }
        run.push(character);
    }
    close(&mut run, run_unspaced);
    terms
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalization_leaves_text_of_stable_characters_as_it_is() {
        use icu_normalizer::properties::{
            CanonicalCombiningClassMapBorrowed, CanonicalDecompositionBorrowed, Decomposed,
        };
        let decompositions = CanonicalDecompositionBorrowed::new();
        let classes = CanonicalCombiningClassMapBorrowed::new();
        let nfc = ComposingNormalizerBorrowed::new_nfc();
        let mut stable = String::new();
        for character in (0..=u32::from(char::MAX)).filter_map(char::from_u32) {
            if let Decomposed::Expansion(_, second) = decompositions.decompose(character) {
                assert!(!is_nfc_stable(second), "{:X}", u32::from(character));
            }
            if is_nfc_stable(character) {
                assert_eq!(classes.get_u8(character), 0, "{:X}", u32::from(character));
                stable.push(character);
            }
        }
        assert_eq!(nfc.normalize(&stable), stable.as_str());
    }

    #[test]
    fn letters_and_digits_are_what_the_standard_library_calls_them() {
        for character in (0..=u32::from(char::MAX)).filter_map(char::from_u32) {
            assert_eq!(
                is_letter_or_digit(character),
                character.is_alphanumeric(),
                "{:X}",
                u32::from(character)
            );
        }
    }

    #[test]
    fn the_ascii_prefix_ends_at_the_first_byte_past_ascii() {
        for length in 0..=40 {
            for place in 0..=length {
                let mut bytes = vec![b'a'; length];
                if let Some(byte) = bytes.get_mut(place) {
                    *byte = 0xEA;
                }
                assert_eq!(ascii_prefix_length(&bytes), place, "{length} {place}");
            }
        }
    }

    #[test]
    fn every_character_is_lowered_as_the_standard_library_lowers_it() {
        // `Σ` takes the standard library's own path, so it is left to the mixed test.
        let mut text = String::new();
        for character in (0..=u32::from(char::MAX))
            .filter_map(char::from_u32)
            .filter(|&character| character != 'Σ')
        {
            text.push('a');
            text.push(character);
            text.push('B');
        }
        let (ours, theirs) = (lowercase(&text), text.to_lowercase());
        let first_difference = ours
            .chars()
            .zip(theirs.chars())
            .position(|(left, right)| left != right);
        assert_eq!(first_difference, None);
        assert_eq!(ours, theirs);
    }

    #[test]
    fn mixed_text_and_sigma_are_lowered_as_the_standard_library_lowers_them() {
        let pieces = [
            "ΑΣ",
            "Σ",
            " ",
            "ΌΣΟΣ.",
            "İ",
            "Ǆ",
            "지도",
            "ÉCOLE",
            "\u{301}",
            "x",
            "'",
            "ẞ",
        ];
        let mut seed = 0x9E37_79B9_7F4A_7C15_u64;
        let mut next = || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };
        let mut texts = vec!["ΑΣ".to_string(), "x ΑΣ'".to_string()];
        for _ in 0..3_000 {
            let length = 1 + next() % 8;
            let text: String = (0..length)
                .map(|_| {
                    let at = usize::try_from(next() % pieces.len() as u64).unwrap_or(0);
                    pieces.get(at).copied().unwrap_or_default()
                })
                .collect();
            texts.push(text);
        }
        for text in texts {
            assert_eq!(lowercase(&text), text.to_lowercase(), "{text:?}");
        }
    }

    fn overlap(one: &str, other: &str) -> f64 {
        let (one, other) = (title_terms(one), title_terms(other));
        let shared = one.intersection(&other).count();
        answer_format::number::share(shared, one.union(&other).count())
    }

    fn sorted_terms(text: &str) -> Vec<String> {
        let mut terms: Vec<String> = title_terms(text).into_iter().collect();
        terms.sort();
        terms
    }

    #[test]
    fn a_spaced_title_is_split_into_words_of_two_characters_or_more() {
        assert_eq!(sorted_terms("Auth-Login v2 a"), ["auth", "login", "v2"]);
        assert_eq!(
            sorted_terms("Caf\u{e9} R\u{e9}sum\u{e9}"),
            ["caf\u{e9}", "r\u{e9}sum\u{e9}"]
        );
    }

    #[test]
    fn korean_japanese_and_chinese_titles_share_terms_with_their_near_duplicates() {
        for (one, other) in [
            ("사용자 인증", "사용자의 인증"),
            ("로그인 처리", "로그인을 처리하기"),
            ("ユーザー認証", "ユーザーの認証"),
            ("用户认证", "用户身份认证"),
        ] {
            let shared = overlap(one, other);
            assert!(shared >= 0.3, "{one} and {other} overlap {shared}");
        }
        assert_eq!(sorted_terms("API키 관리"), ["api", "관리", "키"]);
        assert_eq!(overlap("사용자 인증", "결제 처리"), 0.0);
        // A title decomposed on disk shares its terms with the composed one.
        assert_eq!(
            overlap(
                "\u{c8fc}\u{bb38}",
                "\u{110c}\u{116e}\u{1106}\u{116e}\u{11ab}"
            ),
            1.0
        );
    }

    #[test]
    fn composed_and_decomposed_text_fold_to_the_same_text() {
        // U+C8FC is U+110C U+116E decomposed; U+00C9 is E and a combining acute.
        assert_eq!(
            folded("\u{c8fc}\u{bb38}"),
            folded("\u{110c}\u{116e}\u{1106}\u{116e}\u{11ab}")
        );
        assert_eq!(folded("E\u{301}clair"), folded("\u{c9}clair"));
        assert_eq!(folded("\u{c9}CLAIR"), "\u{e9}clair");
    }

    #[test]
    fn words_are_letters_and_digits_of_any_script() {
        let text = folded("\u{c8fc}\u{bb38} \u{CDE8}\u{c18c}-v2, Order");
        assert_eq!(
            words(&text).collect::<Vec<_>>(),
            ["\u{c8fc}\u{bb38}", "\u{CDE8}\u{c18c}", "v2", "order"]
        );
    }
}
