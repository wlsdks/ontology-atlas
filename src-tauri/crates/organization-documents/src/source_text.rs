//! The text a quote is looked for in: a source under `sources/`, read once per folder read and
//! compared after NFC with every run of whitespace read as one space.

use std::collections::{BTreeSet, HashMap};

use confined_files::{RawSourcePath, VaultRoot};
use icu_normalizer::ComposingNormalizerBorrowed;
use raw_source_text::{
    MAX_UNIT_LIMIT, PartStop, SOURCE_MAX_BYTES, SourceFormat, UnitWindow, read_units,
    read_whole_source,
};
use rayon::prelude::*;

/// A source path as the folder compares it: composed (NFC). macOS lists a Korean file name
/// decomposed, while a claim's `source:` and a typed log line are composed.
pub(crate) fn composed_path(path: &str) -> std::borrow::Cow<'_, str> {
    ComposingNormalizerBorrowed::new_nfc().normalize(path)
}

/// A source as the quote check sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SourceText {
    /// The text, squashed ([`squash`]).
    Squashed(String),
    /// An HTML file, both ways a quote is copied from it.
    Html(HtmlText),
    /// A DOCX or XLSX, as its units read.
    Units(UnitsText),
    /// A format nobody can read here (a PDF, an image): a quote from it is accepted unchecked.
    NotReadableHere,
    /// Not a file under `sources/` that can be read, and why.
    Missing(String),
}

/// An HTML source: its words as `read_source` and a browser show them, and the file with its markup.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HtmlText {
    /// The words, squashed; empty when the file has more units than one read holds.
    pub words: String,
    /// The file as it is, squashed.
    pub file: String,
}

impl HtmlText {
    /// Whether `quote`, squashed, is in either.
    pub fn holds(&self, quote: &str) -> bool {
        self.words.contains(quote) || self.file.contains(quote)
    }
}

/// A DOCX or XLSX source as its units read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitsText {
    /// The text, squashed, and for a workbook with its empty cells dropped ([`without_empty_cells`]).
    pub text: String,
    pub workbook: bool,
    /// Each part whose reading stopped partway; the text holds none of it past that point.
    pub stops: Vec<PartStop>,
}

impl UnitsText {
    /// Whether `quote`, squashed, is in the text; in a workbook, with empty cells dropped from both.
    pub fn holds(&self, quote: &str) -> bool {
        if self.workbook {
            self.text.contains(without_empty_cells(quote).as_str())
        } else {
            self.text.contains(quote)
        }
    }
}

/// `squashed` with a cell separator that follows another dropped: a row reads `a | | c` where an
/// empty cell keeps its place, and `a | c` in a quote copied when it did not, so both are `a | c`.
/// Linear in the length of `squashed`.
pub fn without_empty_cells(squashed: &str) -> String {
    let mut kept = String::with_capacity(squashed.len());
    let mut last_was_separator = false;
    for word in squashed.split(' ') {
        let is_separator = word == "|";
        if is_separator && last_was_separator {
            continue;
        }
        if !kept.is_empty() {
            kept.push(' ');
        }
        kept.push_str(word);
        last_was_separator = is_separator;
    }
    kept
}

/// `text` in NFC with every run of whitespace one space and none at either end. Linear in the
/// length of `text`.
pub fn squash(text: &str) -> String {
    let composed = ComposingNormalizerBorrowed::new_nfc().normalize(text);
    let mut squashed = String::with_capacity(composed.len());
    for word in composed.split_whitespace() {
        if !squashed.is_empty() {
            squashed.push(' ');
        }
        squashed.push_str(word);
    }
    squashed
}

/// Every source in `paths`, each read once, on the caller's rayon pool.
pub fn read_sources(root: &VaultRoot, paths: BTreeSet<String>) -> HashMap<String, SourceText> {
    paths
        .into_par_iter()
        .map(|path| {
            let text = read_source(root, &path);
            (path, text)
        })
        .collect()
}

fn read_source(root: &VaultRoot, path: &str) -> SourceText {
    let parsed = match RawSourcePath::parse(path) {
        Ok(parsed) if parsed.as_str() == composed_path(path) => parsed,
        Ok(_) => return SourceText::Missing(format!("`{path}` is not spelled as its file")),
        Err(refusal) => return SourceText::Missing(refusal.to_string()),
    };
    let format = SourceFormat::of_extension(&parsed.extension());
    if !format.has_reader() {
        return match root.read_raw_source(&parsed, 0) {
            Err(confined_files::RawSourceReadRefusal::TooLarge { .. }) => {
                SourceText::NotReadableHere
            }
            Err(refusal) => SourceText::Missing(refusal.to_string()),
            Ok(_) => SourceText::NotReadableHere,
        };
    }
    let bytes = match root.read_raw_source(&parsed, SOURCE_MAX_BYTES) {
        Ok(bytes) => bytes,
        Err(refusal) => return SourceText::Missing(refusal.to_string()),
    };
    match format {
        SourceFormat::Docx | SourceFormat::Xlsx => {
            match joined_units(&bytes, &parsed.extension(), format == SourceFormat::Xlsx) {
                Ok(units) => SourceText::Units(units),
                Err(reason) => SourceText::Missing(reason),
            }
        }
        SourceFormat::Html => SourceText::Html(HtmlText {
            words: html_words(&bytes, &parsed.extension()),
            file: squash(&String::from_utf8_lossy(&bytes)),
        }),
        _ => SourceText::Squashed(squash(&String::from_utf8_lossy(&bytes))),
    }
}

/// The words of an HTML file, squashed.
fn html_words(bytes: &[u8], extension: &str) -> String {
    let units =
        read_whole_source(bytes, extension).map_or_else(|_| Vec::new(), |whole| whole.units);
    let lines: Vec<&str> = units.iter().map(|unit| unit.text.as_str()).collect();
    squash(&lines.join("\n"))
}

/// The text of every unit of a DOCX or XLSX, one window at a time, and where its reading stopped,
/// or why it could not be read.
fn joined_units(bytes: &[u8], extension: &str, workbook: bool) -> Result<UnitsText, String> {
    let mut text = String::new();
    let mut stops: Vec<PartStop>;
    let mut window = UnitWindow {
        from: 1,
        limit: MAX_UNIT_LIMIT,
        sheet: None,
    };
    loop {
        let units = match read_units(bytes, extension, &window) {
            Ok(units) => units,
            Err(error) => return Err(error.to_string()),
        };
        for unit in &units.units {
            text.push_str(&unit.text);
            text.push('\n');
        }
        stops = units.stops;
        match units.next {
            Some(next) if units.truncated && next > window.from => window.from = next,
            _ => break,
        }
    }
    let squashed = squash(&text);
    Ok(UnitsText {
        text: if workbook {
            without_empty_cells(&squashed)
        } else {
            squashed
        },
        workbook,
        stops,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn squash_reads_every_run_of_whitespace_as_one_space() {
        assert_eq!(squash("  a\t\tb\r\n\n c \u{3000}d "), "a b c d");
    }

    #[test]
    fn an_empty_cell_is_dropped_between_separators_and_nothing_else_is() {
        assert_eq!(without_empty_cells("a | | | c | d"), "a | c | d");
        assert_eq!(without_empty_cells("| | b"), "| b");
        assert_eq!(without_empty_cells("a || c"), "a || c");
    }

    #[test]
    fn squash_composes_a_decomposed_hangul_syllable() {
        let decomposed = "\u{1112}\u{1161}\u{11AB}";
        assert_eq!(squash(decomposed), "\u{D55C}");
    }
}
