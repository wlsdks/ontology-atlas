//! The report of the vault's validation, built once for the tools that show it: `validate_vault`
//! pages it and the briefs carry its first page as one more check.
//!
//! A claim about code is made only against a repository that is known: the one the server was
//! started for when it was found, or the `repoRoot` the call names. Without one the report says
//! what was not measured instead of measuring the working directory.

use std::sync::Arc;

use build_depth::{BuildDepthInput, finalize_gate, measure_build_depth, measure_with_gate};
use confined_files::{DiskSource, ProbedSource, SourceFiles, SourceProbes, VaultRoot};
use meaning_findings::WITNESS_TEXT_MAX_BYTES;
use repository_survey::Survey;
use source_reads::ReadsUnder;
use source_scan::{FolderPlacementError, place_folder};
use vault_document::{FileReadError, Issue, LoadedDocument, ReferenceIndex};
use vault_validation::{
    EvidenceDrift, EvidenceHistory, ProblemList, SummaryFreshness, ValidationFrame, collect_issues,
    evidence_drift, evidence_drift_root_missing, list_problems, path_drift,
    path_drift_root_missing, path_drift_unchecked, raw_source_issues, summary_freshness,
};

use super::import_scan_target::ScanTarget;
use super::kept_checks::{Checks, ChecksAsked};
use super::kept_survey::{kept_survey, survey_from_disk};
use super::vault_repository::{Located, locate, locate_from};
use crate::dispatch::CallContext;
use crate::error::ToolError;

fn finished<T>(handle: std::thread::ScopedJoinHandle<'_, T>) -> T {
    handle
        .join()
        .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
}

/// Whether each summary node was last written before its membership last changed, from the
/// history of the repository the vault lies in.
fn summary_freshness_of(
    context: &CallContext<'_>,
    documents: &[LoadedDocument],
) -> Result<SummaryFreshness, ToolError> {
    Ok(match locate(context, "node_revisions")? {
        Located::Found(found) => summary_freshness(
            documents,
            Ok((&found.repository, &found.scope)),
            context.kept_history(),
        ),
        Located::Missing(missing) => {
            summary_freshness(documents, Err(missing.reason()), context.kept_history())
        }
    })
}

/// Whether the code each concept cites moved after the concept was last written, from the history
/// of the repository `target` lies in; the cited files themselves are read from `disk`.
fn evidence_from_history(
    context: &CallContext<'_>,
    documents: &[LoadedDocument],
    target: &ScanTarget,
    disk: &DiskSource,
) -> Result<EvidenceDrift, ToolError> {
    Ok(
        match locate_from(context, "path_last_changes", target.root())? {
            // A code root that cannot be placed is not dated, never widened to the repository's
            // top, where the cited paths name other files.
            Located::Found(found) => match place_folder(&found.top_level, target.root()) {
                Ok(placed) => evidence_drift(
                    documents,
                    Ok(EvidenceHistory {
                        repository: &found.repository,
                        vault_scope: &found.scope,
                        repo_scope: &placed.path,
                        repo_files: disk,
                        repo_root: target.source_root(),
                        kept: context.kept_history(),
                    }),
                    &found.top_level.to_string_lossy(),
                ),
                Err(unplaced) => {
                    evidence_drift(documents, Err(Some(unplaced_reason(&unplaced))), "")
                }
            },
            Located::Missing(missing) => evidence_drift(documents, Err(Some(missing.reason())), ""),
        },
    )
}

/// Why the code root has no place below its repository's top, as the answer names it.
fn unplaced_reason(error: &FolderPlacementError) -> &'static str {
    match error {
        FolderPlacementError::Outside { .. } => "repo-root-outside-repository",
        FolderPlacementError::NotAskable { .. } => "repo-root-not-askable",
    }
}

/// Every row of the validation and what surrounds the rows.
pub struct VaultReport {
    pub frame: ValidationFrame,
    pub list: Arc<ProblemList>,
}

/// What the checks read of the repository besides its files: its survey and the lines this
/// session served below it.
struct MeasuredAgainst<'a> {
    survey: &'a Survey,
    reads: &'a ReadsUnder,
}

/// Where the checks look and what they say when there is nothing to look at.
struct CheckPlace<'a> {
    named: bool,
    repo_root_missing: bool,
    label: &'a str,
    /// The repository the server was started for, named by a drift that was not checked.
    unchecked_root: String,
}

impl CheckPlace<'_> {
    /// A repository is named and is there.
    fn is_grounded(&self) -> bool {
        self.named && !self.repo_root_missing
    }
}

/// The checks that read every body and the repository's files: coverage and the finalize gate,
/// every finding, the problem list and the drift of cited paths.
fn make_checks(
    documents: &[LoadedDocument],
    source: Option<&dyn SourceFiles>,
    measured_against: Option<MeasuredAgainst<'_>>,
    place: &CheckPlace<'_>,
    raw_sources: Vec<(String, Issue)>,
) -> Result<Checks, FileReadError> {
    let with_bodies = documents
        .iter()
        .map(LoadedDocument::with_its_body)
        .collect::<Result<Vec<_>, _>>()?;
    let documents = with_bodies.as_slice();
    let index = ReferenceIndex::new(documents);
    let measured = source.zip(measured_against).map(|(source, against)| {
        measure_with_gate(documents, against.survey, against.reads, source)
    });
    // The gate is read against a repository the call or the server names, even one that is gone:
    // with nothing read, a capability's rule has no read lines to cite.
    let (coverage, survey_findings, finalize_gate) = match measured {
        Some((measured, gate)) => (measured.coverage, measured.findings, Some(gate)),
        None if place.named => {
            let nothing_read = ReadsUnder::default();
            let depth = measure_build_depth(&BuildDepthInput {
                documents,
                survey: None,
                reads: Some(&nothing_read),
                source: None,
            });
            (None, Vec::new(), Some(finalize_gate(documents, &depth)))
        }
        None => (None, Vec::new(), None),
    };
    let issues = collect_issues(documents, &index, source, raw_sources, survey_findings);
    let list = list_problems(&issues.files, issues.by_slug);
    let drift = if place.repo_root_missing {
        path_drift_root_missing(place.label.to_string())
    } else if let Some(source) = source {
        path_drift(documents, source, place.label)
    } else {
        path_drift_unchecked(place.unchecked_root.clone())
    };
    Ok(Checks {
        coverage,
        finalize_gate,
        list: Arc::new(list),
        path_drift: drift,
    })
}

/// The checks of `documents`, kept by the session while nothing they read changed. A census is
/// the app's answer for this call alone, so checks read from one are made anew each call.
fn checks_of(
    context: &CallContext<'_>,
    root: &VaultRoot,
    documents: &[LoadedDocument],
    repo_root: Option<&str>,
    target: &ScanTarget,
    place: &CheckPlace<'_>,
    disk: Option<&DiskSource>,
) -> Result<Arc<Checks>, ToolError> {
    if place.is_grounded() && target.reads_census() {
        let census = target.census_run()?;
        let survey = kept_survey(context, target, &[])?;
        let nothing_read = ReadsUnder::default();
        return Ok(Arc::new(make_checks(
            documents,
            Some(&census),
            Some(MeasuredAgainst {
                survey: &survey,
                reads: &nothing_read,
            }),
            place,
            raw_source_issues(root),
        )?));
    }
    let survey = disk.map(|_| survey_from_disk(context, target, &[]));
    let asked = ChecksAsked {
        repo_root: repo_root.map(str::to_string),
        target: (target.label.clone(), target.root().to_path_buf()),
        named: place.named,
        repo_root_missing: place.repo_root_missing,
        reads: survey
            .as_ref()
            .map(|_| context.source_reads().reads_under(target.source_root())),
        survey,
        raw_sources: raw_source_issues(root),
    };
    let checks = context
        .kept_checks()
        .checks(documents, asked, |asked: &ChecksAsked| {
            let probing = disk.map(|disk| ProbedSource::new(disk));
            let measured_against = asked
                .survey
                .as_deref()
                .zip(asked.reads.as_ref())
                .map(|(survey, reads)| MeasuredAgainst { survey, reads });
            let checks = make_checks(
                documents,
                probing.as_ref().map(|probing| probing as &dyn SourceFiles),
                measured_against,
                place,
                asked.raw_sources.clone(),
            )?;
            let probes = probing.map_or_else(SourceProbes::none, ProbedSource::into_probes);
            Ok::<_, FileReadError>((checks, probes))
        })?;
    Ok(checks)
}

pub fn build_report(
    context: &CallContext<'_>,
    root: &VaultRoot,
    documents: &[LoadedDocument],
    repo_root: Option<&str>,
) -> Result<VaultReport, ToolError> {
    let config = context.config();
    let named = repo_root.is_some() || config.repo_grounded;
    let target = ScanTarget::allow_named(context, repo_root, "repoRoot")?;
    // A root that is not there is one finding, not one for each path that cites a file under it. Only
    // a root read from the disk can be missing: a census holds what the app listed.
    let disk_source =
        (named && !target.reads_census()).then(|| target.source_with_limit(WITNESS_TEXT_MAX_BYTES));
    let repo_root_missing = disk_source
        .as_ref()
        .is_some_and(|disk| disk.kind(target.root()) == Ok(None));
    let grounded = named && !repo_root_missing;
    // A claim about code is read from the disk, or from the census when the app supplies one: the
    // census holds no Git history, so what only Git can date is then not measured.
    let disk = disk_source.filter(|_| grounded);
    let place = CheckPlace {
        named,
        repo_root_missing,
        label: &target.label,
        unchecked_root: config.repo_root.to_string_lossy().into_owned(),
    };

    // What the repository holds (the survey and the checks) and what its history says (two runs
    // of `git`, which wait on a process) do not depend on each other, so they run together.
    let history_disk = disk.as_ref();
    let (checks, freshness, history_evidence) = std::thread::scope(|scope| {
        let freshness = scope.spawn(|| summary_freshness_of(context, documents));
        let history_evidence = history_disk
            .map(|disk| scope.spawn(|| evidence_from_history(context, documents, &target, disk)));
        let checks = checks_of(
            context,
            root,
            documents,
            repo_root,
            &target,
            &place,
            disk.as_ref(),
        );
        (checks, finished(freshness), history_evidence.map(finished))
    });
    let checks = checks?;
    let freshness = freshness?;
    let evidence = if repo_root_missing {
        evidence_drift_root_missing()
    } else if grounded {
        match history_evidence {
            Some(from_history) => from_history?,
            None => evidence_drift(documents, Err(Some("census-has-no-git-history")), ""),
        }
    } else {
        evidence_drift(documents, Err(None), "")
    };

    Ok(VaultReport {
        frame: ValidationFrame {
            scanned: documents.len(),
            repo_root_missing,
            coverage: checks.coverage.clone(),
            finalize_gate: checks.finalize_gate.clone(),
            summary_freshness: freshness,
            evidence_drift: evidence,
            path_drift: checks.path_drift.clone(),
        },
        list: Arc::clone(&checks.list),
    })
}

#[cfg(test)]
mod tests {
    use vault_document::{DocumentCache, LoadedVault};

    use super::*;

    #[test]
    fn a_note_that_cannot_be_read_again_fails_the_checks_and_is_not_judged_empty() {
        let folder = tempfile::tempdir().expect("a folder");
        let note = folder.path().join("pay.md");
        std::fs::write(&note, "---\nkind: capability\ntitle: Pay\n---\n\nPays.\n").expect("write");
        let root = VaultRoot::open(folder.path()).expect("a vault");
        let vault = LoadedVault::load(&root, &DocumentCache::new()).expect("load");
        std::fs::remove_file(&note).expect("remove");
        let place = CheckPlace {
            named: false,
            repo_root_missing: false,
            label: "",
            unchecked_root: String::new(),
        };
        let checked = make_checks(vault.documents(), None, None, &place, Vec::new());
        assert!(matches!(checked, Err(FileReadError::Changed { .. })));
    }
}
