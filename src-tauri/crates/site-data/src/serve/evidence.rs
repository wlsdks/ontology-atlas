//! The faked runtime's answer to `open_vault/evidence.rs`, from the folder it holds and the history
//! the caller made up. This program runs no Git: a line without a history is answered as the app
//! answers for a folder in no repository.

use std::collections::{HashMap, HashSet};

use folder_answers::evidence::{
    self, cited_by, CitingNotes, DocDatesQuestion, DocDatesReply, EvidenceQuestion, EvidenceReply,
    EvidenceRows, GitFacts,
};
use open_folder::OpenFolder;
use serde::Deserialize;
use vault_validation::{is_same_code, PathChange};

/// What a `open_vault_evidence_states` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct EvidenceStatesAsked {
    question: EvidenceQuestion,
    history: Option<SentHistory>,
}

/// What a `open_vault_doc_dates` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct DocDatesAsked {
    question: DocDatesQuestion,
    history: Option<SentHistory>,
}

/// What Git would say. A path it does not list is as `others` says, and without one was never
/// committed and is not on the disk.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct SentHistory {
    /// By path under the folder.
    documents: HashMap<String, SentChange>,
    /// By path under the repository.
    cited: HashMap<String, SentChange>,
    /// Paths under the folder that differ from the last commit.
    uncommitted: HashSet<String>,
    others: SentChange,
    /// Files whose text then and now tells whether more than comments changed.
    texts: Vec<SentTexts>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct SentChange {
    exists: bool,
    is_dir: bool,
    last_changed_at: Option<String>,
    last_commit: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SentTexts {
    commit: String,
    path: String,
    before: Option<String>,
    after: Option<String>,
}

impl From<SentChange> for PathChange {
    fn from(sent: SentChange) -> Self {
        Self {
            exists: sent.exists,
            is_dir: sent.is_dir,
            last_changed_at: sent.last_changed_at,
            last_commit: sent.last_commit,
        }
    }
}

impl SentHistory {
    /// What Git would say of the folder's notes and of `cited`.
    fn facts(&self, rows: &EvidenceRows, cited: Vec<String>) -> GitFacts {
        let change = |listed: &HashMap<String, SentChange>, path: &str| -> PathChange {
            listed.get(path).unwrap_or(&self.others).clone().into()
        };
        GitFacts {
            documents: rows
                .documents()
                .map(|path| (path.to_string(), change(&self.documents, path)))
                .collect(),
            cited: cited
                .into_iter()
                .map(|path| {
                    let change = change(&self.cited, &path);
                    (path, change)
                })
                .collect(),
            uncommitted: Some(self.uncommitted.clone()),
        }
    }

    /// The moved files whose text then and now differs only in comments, imports or layout.
    fn unchanged(self) -> HashSet<(String, String)> {
        self.texts
            .into_iter()
            .filter(|texts| match (&texts.before, &texts.after) {
                (Some(before), Some(after)) => is_same_code(&texts.path, before, after),
                _ => false,
            })
            .map(|texts| (texts.commit, texts.path))
            .collect()
    }
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "every question of the held folder answers the same way"
)]
pub(super) fn evidence_states(
    folder: &mut OpenFolder,
    asked: EvidenceStatesAsked,
) -> Result<EvidenceReply, &'static str> {
    let rows = EvidenceRows::of(folder);
    let citing = match &asked.question {
        EvidenceQuestion::CitedBy { paths, project } => {
            return Ok(cited_by(&rows, paths, project.as_deref()));
        }
        EvidenceQuestion::States => CitingNotes::of_concepts(&rows),
        EvidenceQuestion::StaleNotes => CitingNotes::of_rechecked(&rows),
    };
    let cited = citing.cited_paths();
    if cited.is_empty() && asked.question == EvidenceQuestion::States {
        return Ok(EvidenceReply::NoPaths);
    }
    let Some(history) = asked.history else {
        return Ok(EvidenceReply::Unreadable);
    };
    let git = history.facts(&rows, cited);
    let unchanged = history.unchanged();
    Ok(if asked.question == EvidenceQuestion::StaleNotes {
        citing.stale_notes(&git, &unchanged)
    } else {
        citing.states(&git, &unchanged)
    })
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "every question of the held folder answers the same way"
)]
pub(super) fn doc_dates(
    folder: &mut OpenFolder,
    asked: DocDatesAsked,
) -> Result<DocDatesReply, &'static str> {
    let rows = EvidenceRows::of(folder);
    let git = asked
        .history
        .map(|history| history.facts(&rows, Vec::new()));
    Ok(evidence::doc_dates(&rows, git.as_ref(), &asked.question))
}
