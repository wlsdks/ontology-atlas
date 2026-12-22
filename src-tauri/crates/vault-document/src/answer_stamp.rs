//! The mark an agent writes right after what a person answered: `(a person's answer, 2026-12-22)`,
//! the same English words whichever language the request or the document is in
//! (`answer-request.ts`).

use std::ops::Range;

const OPENING: &str = "(a person";
const APOSTROPHES: [char; 2] = ['\'', '\u{2019}'];
const NAMED: &str = "s answer, ";
const DATE_SHAPE: &str = "0000-00-00";

/// One dated answer mark in a text kept on one line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AnswerStamp<'a> {
    /// Its bytes, brackets included.
    pub(crate) at: Range<usize>,
    /// `YYYY-MM-DD`, as written.
    pub(crate) date: &'a str,
}

impl AnswerStamp<'_> {
    /// The mark as the request spells it, whichever apostrophe the document has.
    pub(crate) fn text(&self) -> String {
        format!("{OPENING}'{NAMED}{})", self.date)
    }
}

fn is_date(text: &str) -> bool {
    text.len() == DATE_SHAPE.len()
        && text.bytes().zip(DATE_SHAPE.bytes()).all(|(byte, shape)| {
            if shape == b'0' {
                byte.is_ascii_digit()
            } else {
                byte == shape
            }
        })
}

/// Every dated answer mark of `text`, in order. O(its bytes).
pub(crate) fn answer_stamps(text: &str) -> impl Iterator<Item = AnswerStamp<'_>> {
    text.match_indices(OPENING).filter_map(|(start, _)| {
        let after = text.get(start + OPENING.len()..)?;
        let dated = after.strip_prefix(APOSTROPHES)?.strip_prefix(NAMED)?;
        let date = dated.get(..DATE_SHAPE.len()).filter(|date| is_date(date))?;
        let rest = dated.get(DATE_SHAPE.len()..)?.strip_prefix(')')?;
        Some(AnswerStamp {
            at: start..text.len() - rest.len(),
            date,
        })
    })
}

pub(crate) fn first_answer_stamp(text: &str) -> Option<AnswerStamp<'_>> {
    answer_stamps(text).next()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mark_is_the_words_the_request_gives_with_a_date() {
        let text =
            "네. (a person's answer, 2026-12-22) No. (a person\u{2019}s answer, 2026-12-23).";
        let found: Vec<String> = answer_stamps(text).map(|stamp| stamp.text()).collect();
        assert_eq!(
            found,
            vec![
                "(a person's answer, 2026-12-22)",
                "(a person's answer, 2026-12-23)"
            ]
        );
        for text in [
            "(a person's answer)",
            "(a person's answer, DATE)",
            "(a person's answer, 2026-12-2)",
            "(a person's answer, 2026-12-22",
            "(a person's answer, 2026-12-2é)",
            "(a person's run, 2026-12-22)",
            "a person's answer, 2026-12-22",
        ] {
            assert_eq!(first_answer_stamp(text), None, "{text}");
        }
    }
}
