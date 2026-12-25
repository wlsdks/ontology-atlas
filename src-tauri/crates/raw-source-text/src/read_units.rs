//! The one entry: the bytes of a raw source and its extension in, the window of citable units out.

use std::borrow::Cow;

use crate::citable_unit::Unit;
use crate::docx_units::offer_docx_units;
use crate::office_xml::PartStop;
use crate::plain_units::{offer_html_units, offer_line_units, offer_table_units};
use crate::source_format::SourceFormat;
use crate::unit_sink::UnitSink;
use crate::unit_window::{UnitWindow, WindowCollector};
use crate::units_error::UnitsError;
use crate::xlsx_units::offer_xlsx_units;
use crate::zip_archive::ZipArchive;

/// The bytes Git looks at for a NUL before it calls a file binary.
const BINARY_TEST_BYTES: usize = 8000;

/// A window of a source's units, and what a reader needs to ask for the next one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CitableUnits {
    pub format: SourceFormat,
    /// Every unit the source has, not only the ones returned.
    pub unit_count: usize,
    pub from: usize,
    pub units: Vec<Unit>,
    pub truncated: bool,
    /// The `from` that continues after the last unit returned, when `truncated`.
    pub next: Option<usize>,
    pub note: Option<String>,
    /// Each part of a DOCX or XLSX that was not read to its end; the note says the same in words.
    pub stops: Vec<PartStop>,
}

const NO_TEXT_ADVICE: &str =
    "Cite the file by page (`#p<n>`) only when a person can find that page in it.";

/// Whether an unpacked ZIP entry is checked against the checksum the archive records for it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Checksums {
    Ignored,
    Verified,
}

/// What a source was read as, besides the units its sink was offered.
pub(crate) struct Cut {
    pub(crate) format: SourceFormat,
    notes: Vec<String>,
    pub(crate) stops: Vec<PartStop>,
}

impl Cut {
    fn unread(format: SourceFormat, note: String) -> Self {
        Self {
            format,
            notes: vec![note],
            stops: Vec::new(),
        }
    }

    pub(crate) fn stopped(&self) -> bool {
        !self.stops.is_empty()
    }

    /// The notes and one for each stop, in order, as one, or `None` when there are none.
    pub(crate) fn note(&self) -> Option<String> {
        let notes: Vec<String> = self
            .notes
            .iter()
            .cloned()
            .chain(self.stops.iter().map(PartStop::note))
            .collect();
        (!notes.is_empty()).then(|| notes.join(" "))
    }
}

/// The text of a file read as UTF-8, with a note when part of it is not.
fn text_of<'a>(bytes: &'a [u8], notes: &mut Vec<String>) -> Cow<'a, str> {
    let text = String::from_utf8_lossy(bytes);
    if matches!(text, Cow::Owned(_)) {
        notes.push(
            "Part of the file is not UTF-8 text, and each byte sequence that could not be read is shown as U+FFFD: do not quote those places. Save the file as UTF-8 to read all of it.".to_string(),
        );
    }
    text
}

/// Offers every unit of `bytes`, the file named `<something>.<extension>`, to `sink`; of an XLSX,
/// only the units of `sheet` when it names one.
pub(crate) fn cut_units(
    bytes: &[u8],
    extension: &str,
    sheet: Option<usize>,
    checksums: Checksums,
    sink: &mut impl UnitSink,
) -> Result<Cut, UnitsError> {
    let format = SourceFormat::of_extension(extension);
    if format.is_text() && bytes.iter().take(BINARY_TEST_BYTES).any(|&byte| byte == 0) {
        let note = format!(
            "The file holds a NUL byte, so it is not text and nothing was read. {NO_TEXT_ADVICE}"
        );
        return Ok(Cut::unread(SourceFormat::Binary, note));
    }
    let mut notes = Vec::new();
    let mut stops = Vec::new();
    match format {
        SourceFormat::Docx => {
            let mut archive = ZipArchive::open(bytes, checksums)?;
            let document = archive
                .unpack("word/document.xml")?
                .ok_or(UnitsError::MissingPart {
                    part: "word/document.xml",
                })?;
            notes.extend(offer_docx_units(
                &String::from_utf8_lossy(&document),
                sink,
                &mut stops,
            ));
        }
        SourceFormat::Xlsx => {
            let mut archive = ZipArchive::open(bytes, checksums)?;
            offer_xlsx_units(&mut archive, sheet, sink, &mut stops)?;
        }
        SourceFormat::Csv => {
            let delimiter = if extension.eq_ignore_ascii_case("tsv") {
                b'\t'
            } else {
                b','
            };
            let unclosed = offer_table_units(&text_of(bytes, &mut notes), delimiter, sink);
            notes.extend(unclosed.map(|line| {
                format!("Unclosed quoted record begins at physical line r{line}; its raw remainder was retained as one unit through EOF. This is not a full CSV/TSV validity check.")
            }));
        }
        SourceFormat::Text => offer_line_units(&text_of(bytes, &mut notes), sink),
        SourceFormat::Html => offer_html_units(&text_of(bytes, &mut notes), sink),
        SourceFormat::Pdf => {
            return Ok(Cut::unread(
                format,
                "A PDF is read natively by the agent runtime, page by page; cite `#p<n>` with the page number. This tool returns no text for it.".to_string(),
            ));
        }
        SourceFormat::Binary => {
            let note = if extension.is_empty() {
                format!("The file has no extension, so no text reader applies. {NO_TEXT_ADVICE}")
            } else {
                format!("No text reader for `.{extension}`. {NO_TEXT_ADVICE}")
            };
            return Ok(Cut::unread(format, note));
        }
    }
    Ok(Cut {
        format,
        notes,
        stops,
    })
}

/// Cuts `bytes`, the file named `<something>.<extension>`, into citable units and keeps `window`.
pub fn read_units(
    bytes: &[u8],
    extension: &str,
    window: &UnitWindow,
) -> Result<CitableUnits, UnitsError> {
    let mut collector = WindowCollector::new(window);
    let cut = cut_units(
        bytes,
        extension,
        window.sheet,
        Checksums::Ignored,
        &mut collector,
    )?;
    let collected = collector.finish();
    let kept = collected.units.len();
    let truncated = collected.first - 1 + kept < collected.unit_count;
    Ok(CitableUnits {
        format: cut.format,
        unit_count: collected.unit_count,
        from: collected.first,
        next: truncated.then_some(collected.first + kept),
        units: collected.units,
        truncated,
        note: cut.note(),
        stops: cut.stops,
    })
}
