//! The palette's exact-phrase test on a body: the query's words in order, any run of whitespace
//! between them, letters compared as a JavaScript regular expression with the `i` flag and no `u`
//! flag compares them: code unit by code unit, each through its single upper-case form.

use answer_format::whitespace::is_whitespace;

/// What `Canonicalize` of ECMAScript makes of one code unit when case is ignored and the pattern is
/// not Unicode-aware.
fn canonical(unit: u16) -> u16 {
    let Some(character) = char::from_u32(u32::from(unit)) else {
        return unit;
    };
    let mut upper = character.to_uppercase();
    let (Some(single), None) = (upper.next(), upper.next()) else {
        return unit;
    };
    match u16::try_from(u32::from(single)) {
        Ok(folded) if !(unit >= 128 && folded < 128) => folded,
        _ => unit,
    }
}

fn is_blank(unit: u16) -> bool {
    char::from_u32(u32::from(unit)).is_some_and(is_whitespace)
}

/// The words of a query, each folded once.
#[derive(Debug, Clone)]
pub(crate) struct Phrase {
    words: Vec<Vec<u16>>,
}

impl Phrase {
    /// `None` when the query has no word.
    pub(crate) fn new(words: &[&str]) -> Option<Self> {
        let words: Vec<Vec<u16>> = words
            .iter()
            .filter(|word| !word.is_empty())
            .map(|word| word.encode_utf16().map(canonical).collect())
            .collect();
        (!words.is_empty()).then_some(Self { words })
    }

    /// The first place the phrase stands in `text` (UTF-16 units) and the length it spans there.
    /// O(|text| * |phrase|).
    pub(crate) fn find(&self, text: &[u16]) -> Option<(usize, usize)> {
        let folded: Vec<u16> = text.iter().copied().map(canonical).collect();
        (0..folded.len())
            .find_map(|start| self.length_at(&folded, start).map(|length| (start, length)))
    }

    /// A word holds no whitespace, so `\s+` before the next word takes every blank there is.
    fn length_at(&self, folded: &[u16], start: usize) -> Option<usize> {
        let mut at = start;
        for (index, word) in self.words.iter().enumerate() {
            if index > 0 {
                let blanks = folded
                    .get(at..)?
                    .iter()
                    .take_while(|&&unit| is_blank(unit))
                    .count();
                if blanks == 0 {
                    return None;
                }
                at += blanks;
            }
            if folded.get(at..at + word.len())? != word.as_slice() {
                return None;
            }
            at += word.len();
        }
        Some(at - start)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(words: &[&str], text: &str) -> Option<(usize, usize)> {
        let text: Vec<u16> = text.encode_utf16().collect();
        Phrase::new(words)?.find(&text)
    }

    #[test]
    fn the_words_stand_in_order_with_any_whitespace_between() {
        assert_eq!(
            found(&["order", "flow"], "An Order\n\t flow"),
            Some((3, 12))
        );
        assert_eq!(found(&["order", "flow"], "orderflow"), None);
        assert_eq!(found(&["ß"], "SS ß"), Some((3, 1)));
        // The Kelvin sign folds to K only with the `u` flag.
        assert_eq!(found(&["k"], "\u{212a}"), None);
    }
}
