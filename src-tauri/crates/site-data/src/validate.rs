//! `site-data validate`: every finding of a vault folder, by the code the MCP server's
//! `validate_vault` reports them with when no repository is named, so `pnpm vault:validate` and an
//! agent read the same findings for the same folder. No claim about code is made: the program is
//! given a folder of notes and no repository.

use std::path::Path;

use confined_files::{VaultRoot, VaultRootError};
use serde::Serialize;
use vault_document::{DocumentCache, FileReadError, LoadedVault, ReferenceIndex, vault_walk};
use vault_validation::{
    Problem, ProblemSummary, collect_issues, list_problems, raw_source_kind_issues,
};

/// Why a folder could not be validated.
#[derive(Debug, thiserror::Error)]
pub(crate) enum ValidateRefusal {
    #[error(transparent)]
    Folder(#[from] VaultRootError),
    #[error(transparent)]
    Unreadable(#[from] FileReadError),
    #[error("the findings could not be written as JSON: {0}")]
    Json(#[from] serde_json::Error),
}

/// The answer: how many notes were read, one row per file with findings (files with an error
/// first, then by slug), and the tally per code, which counts files.
#[derive(Debug, Serialize)]
pub(crate) struct Validation {
    pub scanned: usize,
    pub problems: Vec<Problem>,
    pub summary: ProblemSummary,
}

/// The findings of the folder at `vault`. O(notes + relations).
pub(crate) fn validation(vault: &Path) -> Result<Validation, ValidateRefusal> {
    let root = VaultRoot::open(vault)?;
    let read = LoadedVault::load(&root, &DocumentCache::new())?;
    let documents = read.documents();
    let index = ReferenceIndex::new(documents);
    let issues = collect_issues(
        documents,
        &index,
        None,
        raw_source_kind_issues(&root),
        Vec::new(),
    );
    let mut list = list_problems(&issues.files, issues.by_slug);
    list.summary.vault_walk = vault_walk(read.walk_notice());
    Ok(Validation {
        scanned: documents.len(),
        problems: list.problems,
        summary: list.summary,
    })
}

/// The findings of the folder at `vault` as JSON.
pub(crate) fn answer(vault: &Path) -> Result<Vec<u8>, ValidateRefusal> {
    Ok(serde_json::to_vec(&validation(vault)?)?)
}

#[cfg(test)]
mod tests {
    #![allow(
        clippy::unwrap_used,
        clippy::indexing_slicing,
        reason = "a test: a bad case should fail loudly"
    )]

    use std::fs;

    use super::validation;

    const UID: &str = "01890f3e-7b5d-4c0a-8f14-123456789abc";

    #[test]
    fn a_clean_note_has_no_row_and_a_malformed_one_is_an_error() {
        let folder = tempfile::tempdir().unwrap();
        fs::create_dir(folder.path().join("domains")).unwrap();
        fs::write(
            folder.path().join("domains/clean.md"),
            format!("---\nuid: {UID}\nkind: domain\ntitle: Clean\n---\n"),
        )
        .unwrap();
        fs::write(
            folder.path().join("broken.md"),
            "---\nkind: capability\nelements\n---\n",
        )
        .unwrap();
        let found = validation(folder.path()).unwrap();
        assert_eq!(found.scanned, 2);
        let slugs: Vec<&str> = found.problems.iter().map(|row| row.slug.as_str()).collect();
        assert!(slugs.contains(&"broken"), "{slugs:?}");
        assert_eq!(found.summary.error_files, 1);
        let broken = found
            .problems
            .iter()
            .find(|row| row.slug == "broken")
            .unwrap();
        let codes: Vec<&str> = broken.issues.iter().map(|issue| issue.code).collect();
        assert!(codes.contains(&"malformed-frontmatter-line"), "{codes:?}");
    }

    #[test]
    fn a_note_under_sources_is_a_raw_source_and_never_scanned() {
        let folder = tempfile::tempdir().unwrap();
        fs::create_dir(folder.path().join("sources")).unwrap();
        fs::write(
            folder.path().join("sources/roadmap.md"),
            "---\nkind: domain\ntitle: Roadmap\n---\n",
        )
        .unwrap();
        let found = validation(folder.path()).unwrap();
        assert_eq!(found.scanned, 0);
        assert_eq!(found.summary.error_files, 0);
    }
}
