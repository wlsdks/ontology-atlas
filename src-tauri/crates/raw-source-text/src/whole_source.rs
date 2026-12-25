//! Every unit of a source at once, for a screen on the same computer: a window that ended before
//! the cited unit would report it missing from the file.

use serde::Serialize;

use crate::citable_unit::{Unit, UnitPlace};
use crate::office_xml::PartStop;
use crate::read_units::{Checksums, cut_units};
use crate::source_format::SourceFormat;
use crate::unit_sink::UnitSink;
use crate::units_error::UnitsError;
use crate::zip_archive::UNPACK_BUDGET_BYTES;

/// The most units a whole read keeps: two of Excel's fullest sheets hold 2,097,152 rows, and a
/// 100 MiB log of 50-byte lines as many.
pub const WHOLE_READ_MAX_UNITS: usize = 2 * 1024 * 1024;

/// The most bytes a whole read keeps of text, headings and sheet names. The largest text file read
/// fits when it is UTF-8; one that is not, whose bytes each become a three-byte U+FFFD, fits to
/// 64 MiB. An XLSX whose cells all name one long shared string is refused.
pub const WHOLE_READ_MAX_BYTES: usize = 3 * UNPACK_BUDGET_BYTES;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WholeSource {
    pub format: SourceFormat,
    pub units: Vec<Unit>,
    /// Reading stopped partway, so the units hold only the part before it.
    pub stopped: bool,
    /// Each part of a DOCX or XLSX that was not read to its end.
    #[serde(skip)]
    pub stops: Vec<PartStop>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

struct WholeCollector {
    units: Vec<Unit>,
    max_units: usize,
    bytes_left: usize,
    past_budget: bool,
}

impl WholeCollector {
    fn new(max_units: usize, max_bytes: usize) -> Self {
        Self {
            units: Vec::new(),
            max_units,
            bytes_left: max_bytes,
            past_budget: false,
        }
    }
}

impl UnitSink for WholeCollector {
    fn offer(&mut self, make: impl FnOnce() -> Unit) {
        if self.past_budget || self.units.len() >= self.max_units {
            self.past_budget = true;
            return;
        }
        let unit = make();
        let around = match &unit.place {
            UnitPlace::Bare => 0,
            UnitPlace::Section(heading) => heading.as_ref().map_or(0, String::len),
            UnitPlace::Sheet(name) => name.len(),
        };
        match self
            .bytes_left
            .checked_sub(unit.text.len().saturating_add(around))
        {
            Some(left) => {
                self.bytes_left = left;
                self.units.push(unit);
            }
            None => self.past_budget = true,
        }
    }
}

/// Cuts `bytes`, the file named `<something>.<extension>`, into every citable unit it has. Unlike
/// [`crate::read_units`], a ZIP entry whose bytes do not match their recorded checksum is refused:
/// what this returns is shown to a person as the document's own words.
pub fn read_whole_source(bytes: &[u8], extension: &str) -> Result<WholeSource, UnitsError> {
    let mut collector = WholeCollector::new(WHOLE_READ_MAX_UNITS, WHOLE_READ_MAX_BYTES);
    let cut = cut_units(bytes, extension, None, Checksums::Verified, &mut collector)?;
    if collector.past_budget {
        return Err(UnitsError::WholePastBudget);
    }
    Ok(WholeSource {
        format: cut.format,
        units: collector.units,
        stopped: cut.stopped(),
        note: cut.note(),
        stops: cut.stops,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::citable_unit::UnitKind;

    fn row(text: &str) -> Unit {
        Unit {
            anchor: "s1r1".to_string(),
            place: UnitPlace::Sheet("Fees".to_string()),
            text: text.to_string(),
            kind: UnitKind::Row,
        }
    }

    #[test]
    fn a_unit_past_either_budget_ends_the_read_and_no_later_one_is_built() {
        for (max_units, max_bytes) in [(2, 1000), (1000, 2 * "Feesab".len())] {
            let mut collector = WholeCollector::new(max_units, max_bytes);
            collector.offer(|| row("ab"));
            collector.offer(|| row("ab"));
            assert!(!collector.past_budget, "{max_units} {max_bytes}");
            collector.offer(|| row("c"));
            assert!(collector.past_budget, "{max_units} {max_bytes}");
            collector.offer(|| unreachable!("the read already ended"));
            assert_eq!(collector.units.len(), 2);
        }
    }
}
