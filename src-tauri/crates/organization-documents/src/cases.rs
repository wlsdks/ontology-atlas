//! The cases a person puts in: split at empty lines, and masked before anything is sent. A
//! [`JobCase`] is made only here, so a case in a request is always masked.

use atlas_contract::wire;

use crate::masking::{mask, mask_own_words};
use crate::shape::visible_text;

/// The most cases one request takes: the largest number measured.
pub const CASES_MAX: usize = 24;

/// One case, masked.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JobCase {
    pub(crate) number: u32,
    pub(crate) text: String,
    /// What the person asked of the result of this case alone, in their own words.
    pub(crate) note: Option<String>,
}

impl JobCase {
    /// A case that is done again under the number it has. `None` when it says nothing.
    pub fn again(number: u32, text: &str, note: Option<&str>) -> Option<Self> {
        let said = |text: String| Some(text).filter(|text| !visible_text(text).is_empty());
        Some(Self {
            number,
            text: said(mask(text.trim()))?,
            note: note.and_then(|note| said(mask_own_words(note.trim()))),
        })
    }
}

/// A paste, read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PastedCases<'a> {
    /// The first [`CASES_MAX`], numbered from 1.
    pub taken: Vec<JobCase>,
    /// How many the whole paste holds.
    pub total: usize,
    /// The paste from the first case not taken, byte for byte and so not masked.
    pub rest: &'a str,
}

/// Splits `paste` at its empty lines. Linear in the paste.
pub fn read_cases(paste: &str) -> PastedCases<'_> {
    let mut places: Vec<std::ops::Range<usize>> = Vec::new();
    let mut after_empty = true;
    let mut at = 0;
    for line in paste.split_inclusive(['\n', '\r']) {
        let place = at..at + line.len();
        at = place.end;
        if visible_text(line).is_empty() {
            // The `\n` of a `\r\n` ends its line and is no empty line.
            let ends_line = line == "\n" && paste[..place.start].ends_with('\r');
            after_empty |= !ends_line;
            continue;
        }
        match places.last_mut() {
            Some(case) if !after_empty => case.end = place.end,
            _ => places.push(place),
        }
        after_empty = false;
    }
    let text_at = |place: &std::ops::Range<usize>| paste.get(place.clone()).unwrap_or_default();
    PastedCases {
        taken: places
            .iter()
            .take(CASES_MAX)
            .zip(1..)
            .filter_map(|(place, number)| JobCase::again(number, text_at(place), None))
            .collect(),
        total: places.len(),
        rest: places
            .get(CASES_MAX)
            .and_then(|place| paste.get(place.start..))
            .unwrap_or_default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(paste: &str) -> Vec<String> {
        read_cases(paste)
            .taken
            .into_iter()
            .map(|case| case.text)
            .collect()
    }

    #[test]
    fn empty_lines_separate_cases_and_the_lines_of_one_case_stay_together() {
        assert_eq!(
            texts("one\ntwo\nthree\n\n\nfour\n \t\u{200B}\ncall 010-1234-5678\n\nfive"),
            ["one\ntwo\nthree", "four", "call ***-****-****", "five"]
        );
        assert_eq!(texts("one\r\ntwo\r\n\r\nthree"), ["one\r\ntwo", "three"]);
        assert_eq!(texts("\n\nMon: a\nTue: b\n\n"), ["Mon: a\nTue: b"]);
        assert_eq!(read_cases(" \n\n").total, 0);
    }

    #[test]
    fn what_is_past_the_limit_comes_back_as_it_was() {
        let many: Vec<String> = (1..=26)
            .map(|at| format!("  {at} 010-1234-5678 "))
            .collect();
        let paste = many.join("\n\n");
        let read = read_cases(&paste);
        assert_eq!((read.taken.len(), read.total), (CASES_MAX, 26));
        assert_eq!(read.taken[23].number, 24);
        assert_eq!(read.rest, format!("{}\n\n{}", many[24], many[25]));
        assert_eq!(read_cases("one").rest, "");
    }
}
