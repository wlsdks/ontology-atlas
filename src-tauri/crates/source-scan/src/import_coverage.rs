//! What an import scan can and cannot see, said in every answer so an empty result is read as
//! "nothing observed in the supported languages" and not as "no dependencies".

use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;

use crate::source_walk::LeftUnread;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportCoverage {
    pub contract: &'static str,
    pub supported_languages: [&'static str; 5],
    pub supported_extensions: [&'static str; 11],
    /// Each in lower case, as [`Self::supported_languages`] are.
    pub detected_unsupported_languages: Vec<String>,
    pub all_detected_languages_supported: bool,
    pub zero_edges_meaning: &'static str,
    pub limitations: Vec<String>,
    /// The limitations that leave source files of this repository unread; empty when the scan read
    /// every one it can, in every language it met.
    #[serde(skip)]
    pub gaps: Vec<String>,
}

/// The extensions the scan reads, in the order of their names.
pub const SUPPORTED_EXTENSIONS: [&str; 11] = [
    ".cjs", ".cts", ".go", ".js", ".jsx", ".mjs", ".mts", ".py", ".rs", ".ts", ".tsx",
];

/// Source files named like a credential (`secrets.ts`, `credentials.py`) are never opened, so what
/// they import is missing from the edges; the count says how much.
fn credential_named_sentence(count: usize) -> String {
    let (files, were) = if count == 1 {
        ("source file", "was")
    } else {
        ("source files", "were")
    };
    format!(
        "{count} {files} named like a credential {were} not read: a scan never opens such names, so their imports are not among the edges."
    )
}

/// A scan that stopped at its limit has not seen what the rest of the files import.
fn past_limit_sentence(count: usize) -> String {
    let (files, were) = if count == 1 {
        ("source file", "was")
    } else {
        ("source files", "were")
    };
    format!(
        "{count} more {files} {were} not read: the scan stopped at maxFiles. Every edge and importer count here is a lower bound."
    )
}

/// What is in a folder that would not open is unknown, not absent.
fn unlisted_folders_sentence(count: usize) -> String {
    let (folders, them) = if count == 1 {
        ("folder", "it")
    } else {
        ("folders", "them")
    };
    format!(
        "{count} {folders} could not be opened, so no source file in {them} was read. Every edge and importer count here is a lower bound."
    )
}

/// An import written in a language the scan has no reader for is in no edge, whichever file it names.
fn other_languages_sentence(by_language: &BTreeMap<&'static str, usize>) -> String {
    let named: Vec<String> = by_language
        .iter()
        .map(|(language, count)| format!("{language} {count}"))
        .collect();
    format!(
        "Source files in languages whose imports are not read here, by file count: {}. What they import is not among the edges, so an importer count may be short.",
        named.join(", ")
    )
}

/// A package that was not found was not read, and an import of it by name leads nowhere.
fn package_gaps_sentence(gaps: &[String]) -> String {
    format!(
        "Not every one of the packages this workspace declares was looked for: {}. Source files of the others may be unread, and an import of one by its name may be in no edge. Every edge and importer count here is a lower bound.",
        gaps.join("; ")
    )
}

const AUTOTOOLS_C_SENTENCE: &str = "C include and build dependency graphs are not scanned; zero edges is not evidence that a C repository has no dependencies.";

impl ImportCoverage {
    /// `left_unread` is what the scan came across and did not read; it says nothing of a kind it
    /// left none of.
    pub fn new(autotools_c: bool, jvm_files_scanned: bool, left_unread: &LeftUnread) -> Self {
        let mut limitations: Vec<String> = Vec::new();
        let mut gaps: Vec<String> = Vec::new();
        if autotools_c {
            gaps.push(AUTOTOOLS_C_SENTENCE.to_string());
        }
        if !left_unread.package_gaps.is_empty() {
            gaps.push(package_gaps_sentence(&left_unread.package_gaps));
        }
        if left_unread.past_limit > 0 {
            gaps.push(past_limit_sentence(left_unread.past_limit));
        }
        if left_unread.unlisted_folders > 0 {
            gaps.push(unlisted_folders_sentence(left_unread.unlisted_folders));
        }
        if !left_unread.by_language.is_empty() {
            gaps.push(other_languages_sentence(&left_unread.by_language));
        }
        if jvm_files_scanned {
            limitations.push(
                "Java and Kotlin imports are file edges only (a wildcard import names its package folder): they form no module edges. A type named in its own package and module needs no import and is matched by name without scope resolution, skipping names the file declares, imports, or uses as type parameters or enum entries; a typealias, a file in no package and a Kotlin top-level function called from its own package give no edge.".to_string(),
            );
        }
        limitations.push(
            "Rust evidence covers deterministic use paths, file-backed mod declarations, and exact literal path/include forms; macro expansion, cfg evaluation, and symbol resolution are not inferred.".to_string(),
        );
        if left_unread.credential_named > 0 {
            limitations.push(credential_named_sentence(left_unread.credential_named));
        }
        limitations.extend(gaps.iter().cloned());
        let mut unsupported: BTreeSet<String> = left_unread
            .by_language
            .keys()
            .map(|language| language.to_lowercase())
            .collect();
        if autotools_c {
            unsupported.insert("c".to_string());
        }
        limitations.push(
            "Observed edges are bounded static source evidence, not runtime execution or semantic depends_on approval.".to_string(),
        );
        Self {
            contract: "importScanCoverage:v1",
            supported_languages: ["go", "javascript", "python", "rust", "typescript"],
            supported_extensions: SUPPORTED_EXTENSIONS,
            all_detected_languages_supported: unsupported.is_empty(),
            detected_unsupported_languages: unsupported.into_iter().collect(),
            zero_edges_meaning: "no_supported_static_import_edges_observed",
            limitations,
            gaps,
        }
    }

    /// Without it a count is a lower bound, and an import that was not seen may be there.
    pub fn is_whole(&self) -> bool {
        self.gaps.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_credential_named(credential_named: usize) -> ImportCoverage {
        let left = LeftUnread {
            credential_named,
            ..LeftUnread::default()
        };
        ImportCoverage::new(false, false, &left)
    }

    #[test]
    fn a_folder_that_could_not_be_opened_leaves_the_scan_not_whole() {
        let left = LeftUnread {
            unlisted_folders: 1,
            ..LeftUnread::default()
        };
        let coverage = ImportCoverage::new(false, false, &left);
        assert!(!coverage.is_whole());
        assert!(
            coverage
                .limitations
                .iter()
                .any(|line| line.starts_with("1 folder could not be opened"))
        );
    }

    #[test]
    fn the_sentence_about_unread_credential_files_appears_only_when_there_were_some() {
        let none = with_credential_named(0);
        assert!(
            none.limitations
                .iter()
                .all(|line| !line.contains("credential"))
        );
        let one = with_credential_named(1);
        let many = with_credential_named(3);
        assert!(
            one.limitations
                .iter()
                .any(|line| line.starts_with("1 source file named like a credential was not read"))
        );
        assert!(
            many.limitations.iter().any(
                |line| line.starts_with("3 source files named like a credential were not read")
            )
        );
        assert_eq!(one.limitations.len(), none.limitations.len() + 1);
    }
}
