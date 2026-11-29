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
    let lowered = text.to_lowercase();
    match ComposingNormalizerBorrowed::new_nfc().normalize(&lowered) {
        Cow::Borrowed(_) => Cow::Owned(lowered),
        Cow::Owned(normalized) => Cow::Owned(normalized),
    }
}

/// The words of folded text: runs of letters and digits of any script.
pub(crate) fn words(folded: &str) -> impl Iterator<Item = &str> {
    folded
        .split(|character: char| !character.is_alphanumeric())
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
        if !character.is_alphanumeric() {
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

    fn overlap(one: &str, other: &str) -> f64 {
        let (one, other) = (title_terms(one), title_terms(other));
        let shared = one.intersection(&other).count();
        shared as f64 / one.union(&other).count().max(1) as f64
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
