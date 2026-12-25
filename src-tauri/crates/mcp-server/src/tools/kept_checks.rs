//! The checks of the vault's validation that read every body and the repository's files, kept by
//! the session for as long as everything they read is as it was.
//!
//! Placing the survey's abilities, the findings, the problem list and the drift of cited paths
//! read every capability and element body again (the document cache keeps no text) and look at
//! each cited file, which was most of a `validate_vault` that found nothing changed. They are a
//! function of the documents, the survey, the lines this session served, the raw sources the vault
//! keeps and the repository's files. The first four are compared directly: the documents as the
//! very reads the cache hands out, the survey as the one the survey cache keeps. The repository's
//! files are compared through [`SourceProbes`]: every path the checks asked about, looked at again.
//! Git history is not among them; what it dates is kept by `KeptHistory` and asked on every call.

use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use build_depth::{Coverage, FinalizeBlock};
use confined_files::SourceProbes;
use repository_survey::Survey;
use source_reads::ReadsUnder;
use vault_document::{Issue, LoadedDocument};
use vault_validation::{PathDrift, ProblemList};

use super::kept_for_reads::same_reads;

/// What the checks were asked with, besides the documents and the repository's files.
pub struct ChecksAsked {
    /// The `repoRoot` the call named.
    pub repo_root: Option<String>,
    /// The folder the checks read, as its label and its path.
    pub target: (String, PathBuf),
    /// Whether the call or the server names a repository, and whether it is there.
    pub named: bool,
    pub repo_root_missing: bool,
    /// The survey of that repository, when one was measured against.
    pub survey: Option<Arc<Survey>>,
    /// The lines this session served below it.
    pub reads: Option<ReadsUnder>,
    pub raw_sources: Vec<(String, Issue)>,
}

impl ChecksAsked {
    fn is(&self, other: &Self) -> bool {
        let same_survey = match (&self.survey, &other.survey) {
            (Some(kept), Some(asked)) => Arc::ptr_eq(kept, asked),
            (None, None) => true,
            _ => false,
        };
        same_survey
            && self.repo_root == other.repo_root
            && self.target == other.target
            && self.named == other.named
            && self.repo_root_missing == other.repo_root_missing
            && self.reads == other.reads
            && self.raw_sources == other.raw_sources
    }
}

/// What the checks found.
pub struct Checks {
    pub coverage: Option<Coverage>,
    pub finalize_gate: Option<Vec<FinalizeBlock>>,
    pub list: Arc<ProblemList>,
    pub path_drift: PathDrift,
}

struct Kept {
    asked: ChecksAsked,
    /// The reads the checks were made from, in the order the vault lists them.
    documents: Vec<LoadedDocument>,
    probes: SourceProbes,
    checks: Arc<Checks>,
}

/// The last checks of one session's vault.
#[derive(Default)]
pub struct KeptChecks {
    kept: Mutex<Option<Kept>>,
    /// Checks made, not reused, since the session began.
    made: AtomicUsize,
}

impl KeptChecks {
    /// The checks of `documents` asked with `asked`: the kept ones when they were made from these
    /// very reads (the cache's, not copies that hold their bodies, which would keep the text),
    /// asked the same, and every path they looked at is as it was; else those `make` returns, with
    /// the probes of the paths it asked about, kept for the next call.
    pub fn checks<Error>(
        &self,
        documents: &[LoadedDocument],
        asked: ChecksAsked,
        make: impl FnOnce(&ChecksAsked) -> Result<(Checks, SourceProbes), Error>,
    ) -> Result<Arc<Checks>, Error> {
        let stale = {
            let mut kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
            let current = kept.as_ref().filter(|kept| {
                kept.asked.is(&asked)
                    && same_reads(&kept.documents, documents)
                    && kept.probes.still_hold()
            });
            if let Some(current) = current {
                return Ok(Arc::clone(&current.checks));
            }
            kept.take()
        };
        // Checks that no longer match are never answered from again; let them go before the new
        // ones are made, so the two are not held at once.
        drop(stale);
        self.made.fetch_add(1, Ordering::Relaxed);
        let (checks, probes) = make(&asked)?;
        let checks = Arc::new(checks);
        let mut kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        *kept = Some(Kept {
            asked,
            documents: documents.to_vec(),
            probes,
            checks: Arc::clone(&checks),
        });
        Ok(checks)
    }

    /// How many times the checks were made rather than reused.
    pub fn made(&self) -> usize {
        self.made.load(Ordering::Relaxed)
    }
}
