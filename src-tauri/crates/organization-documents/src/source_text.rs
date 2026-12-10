//! The text a quote is looked for in: a source under `sources/`, read once per folder read and
//! compared after NFC with every run of whitespace read as one space.

use std::collections::{BTreeSet, HashMap};

use confined_files::{RawSourcePath, VaultRoot};
use icu_normalizer::ComposingNormalizerBorrowed;
use raw_source_text::{read_units, PartStop, SourceFormat, UnitWindow, MAX_UNIT_LIMIT};
use rayon::prelude::*;

/// The largest source read for a quote check; a larger one is reported as not readable.
pub const SOURCE_MAX_BYTES: u64 = 64 * 1024 * 1024;

/// A source as the quote check sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SourceText {
    /// The text, squashed ([`squash`]).
    Squashed(String),
    /// A DOCX or XLSX whose reading stopped partway: the text read before, squashed, and where
    /// each part stopped.
    CutShort { text: String, stops: Vec<PartStop> },
    /// A format nobody can read here (a PDF, an image): a quote from it is accepted unchecked.
    NotReadableHere,
    /// Not a file under `sources/` that can be read, and why.
    Missing(String),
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
        Ok(parsed) if parsed.as_str() == path => parsed,
        Ok(_) => return SourceText::Missing(format!("`{path}` is not spelled as its file")),
        Err(refusal) => return SourceText::Missing(refusal.to_string()),
    };
    let format = SourceFormat::of_extension(&parsed.extension());
    if matches!(format, SourceFormat::Pdf | SourceFormat::Binary) {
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
        SourceFormat::Docx | SourceFormat::Xlsx => joined_units(&bytes, &parsed.extension()),
        _ => SourceText::Squashed(squash(&String::from_utf8_lossy(&bytes))),
    }
}

/// The text of every unit of a DOCX or XLSX, one window at a time, and where its reading stopped.
fn joined_units(bytes: &[u8], extension: &str) -> SourceText {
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
            Err(error) => return SourceText::Missing(error.to_string()),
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
    let text = squash(&text);
    if stops.is_empty() {
        SourceText::Squashed(text)
    } else {
        SourceText::CutShort { text, stops }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn squash_reads_every_run_of_whitespace_as_one_space() {
        assert_eq!(squash("  a\t\tb\r\n\n c \u{3000}d "), "a b c d");
    }

    #[test]
    fn squash_composes_a_decomposed_hangul_syllable() {
        let decomposed = "\u{1112}\u{1161}\u{11AB}";
        assert_eq!(squash(decomposed), "\u{D55C}");
    }
}
