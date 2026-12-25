//! The units of one source kept for a search that asks again at every keystroke: every unit's text
//! lower-cased once, end to end in one buffer, and the little it takes to give a passage back as the
//! file wrote it. O(text) to build, O(kept text) a search.

use std::ops::Range;

use memchr::memmem::Finder;

use crate::citable_unit::{Unit, UnitKind, UnitPlace};
use crate::read_units::{Checksums, cut_units};
use crate::source_format::extension_of;
use crate::unit_sink::UnitSink;
use crate::units_error::UnitsError;
use crate::whole_source::WHOLE_READ_MAX_UNITS;

/// The part of [`text_limit`] every file has: as many bytes as the 20 MiB of files one search reads
/// (`src-tauri/crates/vault-screens/src/source_search.rs`).
const SEARCH_BASE_TEXT_BYTES: usize = 20 * 1024 * 1024;
/// The most bytes of text a byte of a text file becomes: one that is not UTF-8 reads as U+FFFD.
const TEXT_BYTES_PER_FILE_BYTE: usize = 3;

/// The most bytes of a passage a search gives back, unless the needle itself is longer. A passage
/// within it is given whole.
pub const EXCERPT_MAX_BYTES: usize = 2 * 1024;
/// How much of a longer passage is given before the needle: at least 85 UTF-16 units, when the
/// screen's caption (`src/views/library/lib/sources/caption-window.ts`) starts at most 33 before it.
const EXCERPT_LEAD_BYTES: usize = 256;

/// Ends each unit in the folded buffer. UTF-8 never holds this byte, so no needle matches across two
/// units.
const UNIT_END: u8 = 0xFF;

/// What a search looks for, in the lower case its caller gave it: the text is folded, the needle is
/// taken as it is.
#[derive(Debug)]
pub struct UnitNeedle<'n>(Finder<'n>);

impl<'n> UnitNeedle<'n> {
    pub fn new(needle: &'n str) -> Self {
        Self(Finder::new(needle))
    }
}

/// The first unit that holds the needle and how many units hold it. Its text is as the file wrote it,
/// and past [`EXCERPT_MAX_BYTES`] only the part around the first place the needle is at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitMatches {
    pub first: Unit,
    pub count: usize,
}

/// Units from `first_unit` on that are of one kind and sit in one place.
#[derive(Debug)]
struct PlaceRun {
    first_unit: usize,
    place: UnitPlace,
    kind: UnitKind,
}

/// One source's units, folded for a search. Only the folded text is kept: a bit says which bytes were
/// `A` to `Z`, and a unit whose lower case differs in any other way keeps its own text.
#[derive(Debug, Default)]
pub struct SearchableUnits {
    folded: Vec<u8>,
    /// Where each unit's [`UNIT_END`] is in `folded`. A read ends at [`text_limit`], 320 MiB for the
    /// largest file, and no letter's lower case is more than three times its size, so a position fits.
    ends: Vec<u32>,
    /// A bit for each byte of `folded` that the file wrote as a capital ASCII letter.
    capitals: Vec<u64>,
    /// The units `folded` and `capitals` cannot give back, by number, in order.
    verbatim: Vec<(usize, Box<str>)>,
    anchors: String,
    anchor_ends: Vec<u32>,
    places: Vec<PlaceRun>,
}

impl SearchableUnits {
    /// The units [`crate::read_whole_source`] cuts `bytes` into, the file at `relative_path`, each
    /// folded as it is cut. A file with more text than [`text_limit`], or more units than a whole
    /// read keeps, is refused ([`UnitsError::is_too_much`]).
    pub fn read(relative_path: &str, bytes: &[u8]) -> Result<Self, UnitsError> {
        let mut folding = Folding::new(text_limit(bytes.len()));
        cut_units(
            bytes,
            &extension_of(relative_path),
            None,
            Checksums::Verified,
            &mut folding,
        )?;
        if folding.past_limit {
            return Err(UnitsError::SearchPastLimit);
        }
        Ok(folding.kept.shrunk())
    }

    fn shrunk(mut self) -> Self {
        self.folded.shrink_to_fit();
        self.ends.shrink_to_fit();
        self.capitals.shrink_to_fit();
        self.verbatim.shrink_to_fit();
        self.anchors.shrink_to_fit();
        self.anchor_ends.shrink_to_fit();
        self.places.shrink_to_fit();
        self
    }

    fn push(&mut self, unit: Unit) {
        let number = self.ends.len();
        let start = self.folded.len();
        let lower = unit.text.to_lowercase();
        self.folded.extend_from_slice(lower.as_bytes());
        self.folded.push(UNIT_END);
        self.ends.push(position(start + lower.len()));
        self.anchors.push_str(&unit.anchor);
        self.anchor_ends.push(position(self.anchors.len()));
        if self
            .places
            .last()
            .is_none_or(|run| run.kind != unit.kind || run.place != unit.place)
        {
            self.places.push(PlaceRun {
                first_unit: number,
                place: unit.place,
                kind: unit.kind,
            });
        }
        if lower == unit.text {
            return;
        }
        // Equal but for the case of ASCII letters: every byte that differs was a capital.
        if lower.eq_ignore_ascii_case(&unit.text) {
            self.capitals.resize(self.folded.len().div_ceil(BITS), 0);
            for (at, _) in unit
                .text
                .bytes()
                .enumerate()
                .filter(|(_, byte)| byte.is_ascii_uppercase())
            {
                if let Some(word) = self.capitals.get_mut((start + at) / BITS) {
                    *word |= 1 << ((start + at) % BITS);
                }
            }
        } else {
            self.verbatim.push((number, unit.text.into_boxed_str()));
        }
    }

    /// Every unit that holds `needle` counted, and the first one given back, or `None` when none does.
    pub fn find(&self, needle: &UnitNeedle<'_>) -> Option<UnitMatches> {
        let mut count = 0;
        let mut first = None;
        let mut at = 0;
        let mut ends = self.ends.iter().enumerate();
        while let Some(hit) = self
            .folded
            .get(at..)
            .and_then(|rest| needle.0.find(rest))
            .map(|found| at + found)
        {
            let Some((number, &end)) = ends.find(|&(_, &end)| end as usize >= hit) else {
                break;
            };
            count += 1;
            first = first.or(Some((number, hit)));
            at = end as usize + 1;
        }
        let (number, hit) = first?;
        Some(UnitMatches {
            first: self.unit(number, hit..hit + needle.0.needle().len())?,
            count,
        })
    }

    /// The heap bytes these units hold.
    pub fn kept_bytes(&self) -> usize {
        let around: usize = self
            .places
            .iter()
            .map(|run| match &run.place {
                UnitPlace::Bare | UnitPlace::Section(None) => 0,
                UnitPlace::Section(Some(name)) | UnitPlace::Sheet(name) => name.capacity(),
            })
            .sum();
        let verbatim: usize = self.verbatim.iter().map(|(_, text)| text.len()).sum();
        self.folded.capacity()
            + self.ends.capacity() * size_of::<u32>()
            + self.capitals.capacity() * size_of::<u64>()
            + self.verbatim.capacity() * size_of::<(usize, Box<str>)>()
            + verbatim
            + self.anchors.capacity()
            + self.anchor_ends.capacity() * size_of::<u32>()
            + self.places.capacity() * size_of::<PlaceRun>()
            + around
    }

    /// The unit with its text around `hit`, a range of `folded`.
    fn unit(&self, number: usize, hit: Range<usize>) -> Option<Unit> {
        let run = self
            .places
            .partition_point(|run| run.first_unit <= number)
            .checked_sub(1)
            .and_then(|run| self.places.get(run))?;
        let anchor = self
            .anchors
            .get(slot(&self.anchor_ends, number, 0)?)?
            .to_string();
        Some(Unit {
            anchor,
            place: match &run.place {
                UnitPlace::Section(Some(heading)) => UnitPlace::Section(Some(beginning(heading))),
                UnitPlace::Sheet(name) => UnitPlace::Sheet(beginning(name)),
                place => place.clone(),
            },
            text: self.text(number, hit)?,
            kind: run.kind,
        })
    }

    fn text(&self, number: usize, hit: Range<usize>) -> Option<String> {
        let unit = slot(&self.ends, number, 1)?;
        let hit = hit.start.checked_sub(unit.start)?..hit.end.checked_sub(unit.start)?;
        if let Ok(kept) = self
            .verbatim
            .binary_search_by_key(&number, |(unit, _)| *unit)
        {
            let (_, text) = self.verbatim.get(kept)?;
            return text
                .get(excerpt(text.as_bytes(), || unfolded(text, &hit)))
                .map(str::to_string);
        }
        let shown = excerpt(self.folded.get(unit.clone())?, || hit);
        let shown = unit.start + shown.start..unit.start + shown.end;
        let text = self
            .folded
            .get(shown.clone())?
            .iter()
            .zip(shown)
            .map(|(&byte, at)| {
                let capital = self
                    .capitals
                    .get(at / BITS)
                    .is_some_and(|word| word >> (at % BITS) & 1 == 1);
                if capital {
                    byte.to_ascii_uppercase()
                } else {
                    byte
                }
            })
            .collect();
        String::from_utf8(text).ok()
    }
}

/// The most bytes of text, anchors, headings and sheet names a search takes from a file of
/// `file_bytes`. A text file never reaches it: its text is within the second part, and the anchors of
/// as many units as a read keeps within the first. Only a DOCX or XLSX that unpacks to many times its own
/// size does.
fn text_limit(file_bytes: usize) -> usize {
    SEARCH_BASE_TEXT_BYTES.saturating_add(file_bytes.saturating_mul(TEXT_BYTES_PER_FILE_BYTE))
}

/// Where a read puts its units: each folded and dropped before the next is cut, until they are more
/// than a search takes from one file.
struct Folding {
    kept: SearchableUnits,
    bytes_left: usize,
    past_limit: bool,
}

impl Folding {
    fn new(max_bytes: usize) -> Self {
        Self {
            kept: SearchableUnits::default(),
            bytes_left: max_bytes,
            past_limit: false,
        }
    }

    /// The rest of the file is read for nothing, and needs no memory beside it.
    fn end(&mut self) {
        self.past_limit = true;
        self.kept = SearchableUnits::default();
    }
}

impl UnitSink for Folding {
    fn has_room_for(&mut self, text_bytes: usize) -> bool {
        if text_bytes > self.bytes_left {
            self.end();
        }
        !self.past_limit
    }

    fn offer(&mut self, make: impl FnOnce() -> Unit) {
        if self.kept.ends.len() >= WHOLE_READ_MAX_UNITS {
            self.end();
        }
        if self.past_limit {
            return;
        }
        let unit = make();
        // A heading or sheet name is kept once for the units that share it.
        let new_place = self
            .kept
            .places
            .last()
            .is_none_or(|run| run.place != unit.place);
        let around = match &unit.place {
            UnitPlace::Section(Some(name)) | UnitPlace::Sheet(name) if new_place => name.len(),
            _ => 0,
        };
        let bytes = unit.text.len() + unit.anchor.len() + around;
        match self.bytes_left.checked_sub(bytes) {
            Some(left) => {
                self.bytes_left = left;
                self.kept.push(unit);
            }
            None => self.end(),
        }
    }
}

/// The part of a unit's `text` a screen is given: all of it within [`EXCERPT_MAX_BYTES`], else the
/// part around `hit`, never cut inside a character or the hit.
fn excerpt(text: &[u8], hit: impl FnOnce() -> Range<usize>) -> Range<usize> {
    if text.len() <= EXCERPT_MAX_BYTES {
        return 0..text.len();
    }
    let hit = hit();
    let start = character_start(text, hit.start.saturating_sub(EXCERPT_LEAD_BYTES));
    start..character_start(text, (start + EXCERPT_MAX_BYTES).max(hit.end))
}

/// `at`, or the start of the character of `text`, which is UTF-8, that `at` is inside.
fn character_start(text: &[u8], at: usize) -> usize {
    (0..=at.min(text.len()))
        .rev()
        .find(|&at| text.get(at).is_none_or(|byte| byte & 0xC0 != 0x80))
        .unwrap_or(0)
}

/// The characters of `text` whose lower case holds `hit`, a range of the lower case of `text`.
fn unfolded(text: &str, hit: &Range<usize>) -> Range<usize> {
    let mut folded = 0;
    let mut start = None;
    for (at, character) in text.char_indices() {
        folded += character.to_lowercase().map(char::len_utf8).sum::<usize>();
        if folded > hit.start {
            start = start.or(Some(at));
        }
        if folded >= hit.end.max(hit.start + 1) {
            return start.unwrap_or(at)..at + character.len_utf8();
        }
    }
    start.unwrap_or(text.len())..text.len()
}

fn beginning(name: &str) -> String {
    let end = character_start(name.as_bytes(), EXCERPT_MAX_BYTES);
    name.get(..end).unwrap_or_default().to_string()
}

const BITS: usize = u64::BITS as usize;

fn position(at: usize) -> u32 {
    u32::try_from(at).unwrap_or(u32::MAX)
}

/// The bytes of item `number` in a buffer whose items end at `ends`, `gap` bytes before the next.
fn slot(ends: &[u32], number: usize, gap: usize) -> Option<Range<usize>> {
    let start = match number.checked_sub(1) {
        Some(before) => *ends.get(before)? as usize + gap,
        None => 0,
    };
    Some(start..*ends.get(number)? as usize)
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    fn line(number: usize, text: &str) -> Unit {
        Unit {
            anchor: format!("l{number}"),
            place: UnitPlace::Bare,
            text: text.to_string(),
            kind: UnitKind::Line,
        }
    }

    fn folded(units: &[Unit]) -> SearchableUnits {
        let mut folding = Folding::new(usize::MAX);
        for unit in units {
            folding.offer(|| unit.clone());
        }
        assert!(!folding.past_limit);
        folding.kept.shrunk()
    }

    /// What the screen did before the search moved here: each unit lower-cased and asked by itself.
    fn one_by_one(units: &[Unit], needle: &str) -> Option<UnitMatches> {
        let mut holding = units
            .iter()
            .filter(|unit| unit.text.to_lowercase().contains(needle));
        let first = holding.next()?.clone();
        Some(UnitMatches {
            first,
            count: 1 + holding.count(),
        })
    }

    #[test]
    fn every_kind_of_unit_is_given_back_as_the_file_wrote_it() {
        let section = |heading: Option<&str>, kind, anchor: &str, text: &str| Unit {
            anchor: anchor.to_string(),
            place: UnitPlace::Section(heading.map(str::to_string)),
            text: text.to_string(),
            kind,
        };
        let units = vec![
            section(None, UnitKind::Paragraph, "p1", "ONE Before"),
            section(
                Some("Records"),
                UnitKind::Heading,
                "h:records",
                "Two Records",
            ),
            section(
                Some("Records"),
                UnitKind::Paragraph,
                "h:records",
                "Three İSTANBUL",
            ),
            section(
                Some("Records"),
                UnitKind::Paragraph,
                "h:records",
                "four 정산 ÜBER",
            ),
            Unit {
                anchor: "s2r3".to_string(),
                place: UnitPlace::Sheet("Quarterly".to_string()),
                text: "FIVE\tRow".to_string(),
                kind: UnitKind::Row,
            },
            line(1, ""),
            line(2, "Six"),
        ];
        let kept = folded(&units);
        for (number, unit) in units.iter().enumerate() {
            let start = slot(&kept.ends, number, 1).unwrap().start;
            assert_eq!(kept.unit(number, start..start).as_ref(), Some(unit));
        }
        assert_eq!(kept.unit(units.len(), 0..0), None);
    }

    #[test]
    fn a_file_past_the_limit_is_refused_and_nothing_of_it_is_held() {
        let row = |sheet: &str, text: &str| Unit {
            anchor: "s1r1".to_string(),
            place: UnitPlace::Sheet(sheet.to_string()),
            text: text.to_string(),
            kind: UnitKind::Row,
        };
        // A sheet's name is kept once, whatever its rows.
        let mut folding = Folding::new("Fees".len() + 2 * "s1r1ab".len());
        folding.offer(|| row("Fees", "ab"));
        folding.offer(|| row("Fees", "ab"));
        assert!(!folding.past_limit);
        folding.offer(|| row("Fees", ""));
        assert!(folding.past_limit);
        assert_eq!(folding.kept.kept_bytes(), 0);
        assert!(!folding.has_room_for(0));
        folding.offer(|| unreachable!("the read already ended"));
    }

    #[test]
    fn a_text_file_never_reaches_the_limit_before_the_most_units_a_read_keeps() {
        // Every byte of it three in the text, beside the longest anchors its lines can have.
        let anchors = format!("l{}", 20 * 1024 * 1024).len() * WHOLE_READ_MAX_UNITS;
        for file_bytes in [0, WHOLE_READ_MAX_UNITS, 20 * 1024 * 1024] {
            assert!(text_limit(file_bytes) >= file_bytes * 3 + anchors);
        }
    }

    #[test]
    fn a_long_heading_or_sheet_name_is_given_to_its_beginning() {
        let long = "정".repeat(EXCERPT_MAX_BYTES);
        let units = [
            Unit {
                anchor: "h:long".to_string(),
                place: UnitPlace::Section(Some(long.clone())),
                text: "fee".to_string(),
                kind: UnitKind::Paragraph,
            },
            Unit {
                anchor: "s1r1".to_string(),
                place: UnitPlace::Sheet(long.clone()),
                text: "rate".to_string(),
                kind: UnitKind::Row,
            },
        ];
        let kept = folded(&units);
        for needle in ["fee", "rate"] {
            match kept.find(&UnitNeedle::new(needle)).unwrap().first.place {
                UnitPlace::Section(Some(name)) | UnitPlace::Sheet(name) => {
                    assert!(long.starts_with(&name));
                    assert_eq!(name.len(), EXCERPT_MAX_BYTES / 3 * 3);
                }
                UnitPlace::Bare | UnitPlace::Section(None) => unreachable!("{needle}"),
            }
        }
    }

    #[test]
    fn a_needle_matches_inside_one_unit_and_counts_the_unit_once() {
        let units = vec![
            line(1, "Fee fee FEE"),
            line(2, "no"),
            line(3, "a fee"),
            line(4, "fe"),
        ];
        let kept = folded(&units);
        let found = kept.find(&UnitNeedle::new("fee")).unwrap();
        assert_eq!((found.count, found.first), (2, line(1, "Fee fee FEE")));
        for across in ["eno", "e\u{0}", "o\na"] {
            assert_eq!(kept.find(&UnitNeedle::new(across)), None, "{across:?}");
        }
        // The needle is the caller's own lower case, never folded again.
        assert_eq!(kept.find(&UnitNeedle::new("FEE")), None);
        assert_eq!(
            SearchableUnits::default().find(&UnitNeedle::new("fee")),
            None
        );
    }

    #[test]
    fn a_needle_longer_than_an_excerpt_is_given_whole() {
        let needle = "정산 ".repeat(EXCERPT_MAX_BYTES);
        let text = format!("{}{needle}{}", "a ".repeat(400), "z ".repeat(4000));
        let found = folded(&[line(1, &text)])
            .find(&UnitNeedle::new(&needle))
            .unwrap();
        assert!(found.first.text.ends_with(&needle));
        assert_eq!(found.first.text.len(), EXCERPT_LEAD_BYTES + needle.len());
    }

    proptest! {
        #[test]
        fn a_search_of_the_kept_units_answers_as_one_unit_at_a_time_does(
            texts in prop::collection::vec("[a-cA-C정산 ÜüİßΣςσ\n\u{1F600}]{0,12}", 0..24),
            needle in "[a-c정산üςσ ]{0,3}",
        ) {
            let units: Vec<Unit> = texts.iter().enumerate().map(|(at, text)| line(at + 1, text)).collect();
            prop_assert_eq!(folded(&units).find(&UnitNeedle::new(&needle)), one_by_one(&units, &needle));
        }

        #[test]
        fn a_long_unit_is_given_as_the_part_around_its_first_hit(
            before in "[aA정 Üİ\u{1F600}]{0,1500}",
            after in "[aAb정 Üİ\u{1F600}]{0,1500}",
            padding in 0..4_usize,
        ) {
            let text = format!("{before}{}Bb정İ{after}", "-".repeat(padding * 700));
            let needle = "bb정i\u{307}";
            let units = [line(1, "none"), line(2, &text), line(3, "BB정İ")];
            let found = folded(&units).find(&UnitNeedle::new(needle)).unwrap();
            let shown = found.first.text;
            prop_assert_eq!((found.count, found.first.anchor), (2, "l2".to_string()));
            if text.len() <= EXCERPT_MAX_BYTES {
                prop_assert_eq!(&shown, &text);
            }
            prop_assert!(shown.len() <= EXCERPT_MAX_BYTES, "{}", shown.len());
            // The file's own words, and the same ones up to the hit as far back as a caption looks.
            prop_assert!(text.contains(&shown));
            let lead = |text: &str| -> Vec<char> {
                let hit = text.find("Bb정İ").unwrap();
                text[..hit].chars().rev().take(EXCERPT_LEAD_BYTES / 4 - 1).collect()
            };
            prop_assert_eq!(lead(&shown), lead(&text));
        }
    }
}
