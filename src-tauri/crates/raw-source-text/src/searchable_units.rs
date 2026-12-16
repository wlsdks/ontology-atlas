//! The units of one source kept for a search that asks again at every keystroke: every unit's text
//! lower-cased once, end to end in one buffer, and the little it takes to give a unit back as the
//! file wrote it. O(text) to build, O(kept text) a search.

use memchr::memmem::Finder;

use crate::citable_unit::{Unit, UnitKind, UnitPlace};
use crate::source_format::extension_of;
use crate::units_error::UnitsError;
use crate::whole_source::read_whole_source;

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

/// The first unit that holds the needle, as the file wrote it, and how many units hold it.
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

/// One source's units, folded for a search. The folded text is the copy that is searched; the
/// original is not kept beside it, because it differs by capital letters alone in almost every unit:
/// a bit for each byte says which were `A` to `Z`, and a unit whose lower case differs in any other
/// way keeps its own text.
#[derive(Debug, Default)]
pub struct SearchableUnits {
    folded: Vec<u8>,
    /// Where each unit's [`UNIT_END`] is in `folded`. A whole read ends at 192 MiB of text and no
    /// letter's lower case is more than three times its size, so a position fits.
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
    /// The units [`read_whole_source`] cuts `bytes` into, the file at `relative_path`.
    pub fn read(relative_path: &str, bytes: &[u8]) -> Result<Self, UnitsError> {
        Ok(Self::of(
            read_whole_source(bytes, &extension_of(relative_path))?.units,
        ))
    }

    pub fn of(units: Vec<Unit>) -> Self {
        let mut kept = Self::default();
        kept.folded
            .reserve_exact(units.iter().map(|unit| unit.text.len() + 1).sum());
        kept.ends.reserve_exact(units.len());
        kept.anchor_ends.reserve_exact(units.len());
        for unit in units {
            kept.push(unit);
        }
        kept.folded.shrink_to_fit();
        kept.capitals.shrink_to_fit();
        kept.verbatim.shrink_to_fit();
        kept.anchors.shrink_to_fit();
        kept.places.shrink_to_fit();
        kept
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
            first = first.or(Some(number));
            at = end as usize + 1;
        }
        Some(UnitMatches {
            first: self.unit(first?)?,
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

    fn unit(&self, number: usize) -> Option<Unit> {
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
            place: run.place.clone(),
            text: self.text(number)?,
            kind: run.kind,
        })
    }

    fn text(&self, number: usize) -> Option<String> {
        if let Ok(kept) = self
            .verbatim
            .binary_search_by_key(&number, |(unit, _)| *unit)
        {
            return self.verbatim.get(kept).map(|(_, text)| text.to_string());
        }
        let range = slot(&self.ends, number, 1)?;
        let text = self
            .folded
            .get(range.clone())?
            .iter()
            .zip(range)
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

const BITS: usize = u64::BITS as usize;

fn position(at: usize) -> u32 {
    u32::try_from(at).unwrap_or(u32::MAX)
}

/// The bytes of item `number` in a buffer whose items end at `ends`, `gap` bytes before the next.
fn slot(ends: &[u32], number: usize, gap: usize) -> Option<std::ops::Range<usize>> {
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
        let kept = SearchableUnits::of(units.clone());
        for (number, unit) in units.iter().enumerate() {
            assert_eq!(kept.unit(number).as_ref(), Some(unit));
        }
        assert_eq!(kept.unit(units.len()), None);
    }

    #[test]
    fn a_needle_matches_inside_one_unit_and_counts_the_unit_once() {
        let units = vec![
            line(1, "Fee fee FEE"),
            line(2, "no"),
            line(3, "a fee"),
            line(4, "fe"),
        ];
        let kept = SearchableUnits::of(units.clone());
        let found = kept.find(&UnitNeedle::new("fee")).unwrap();
        assert_eq!((found.count, found.first), (2, line(1, "Fee fee FEE")));
        for across in ["eno", "e\u{0}", "o\na"] {
            assert_eq!(kept.find(&UnitNeedle::new(across)), None, "{across:?}");
        }
        // The needle is the caller's own lower case, never folded again.
        assert_eq!(kept.find(&UnitNeedle::new("FEE")), None);
        assert_eq!(
            SearchableUnits::of(Vec::new()).find(&UnitNeedle::new("fee")),
            None
        );
    }

    proptest! {
        #[test]
        fn a_search_of_the_kept_units_answers_as_one_unit_at_a_time_does(
            texts in prop::collection::vec("[a-cA-C정산 ÜüİßΣςσ\n\u{1F600}]{0,12}", 0..24),
            needle in "[a-c정산üςσ ]{0,3}",
        ) {
            let units: Vec<Unit> = texts.iter().enumerate().map(|(at, text)| line(at + 1, text)).collect();
            let kept = SearchableUnits::of(units.clone());
            prop_assert_eq!(kept.find(&UnitNeedle::new(&needle)), one_by_one(&units, &needle));
        }
    }
}
