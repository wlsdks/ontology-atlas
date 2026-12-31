//! The faked runtime's answer to `vault-screens/src/open_vault/evidence.rs`, from the folder it holds and the history
//! the caller made up. This program runs no Git: a line without a history is answered as the app
//! answers for a folder in no repository. `open_vault_history` gives an open one history for every
//! later line, which then names only the notes that differ from the last commit.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use folder_answers::evidence::{
    self, AROUND, CitingNotes, CodeFacts, CodeFolders, CodeSource, ConceptCodeFolder,
    DocDatesQuestion, DocDatesReply, EvidenceQuestion, EvidenceReply, EvidenceRows, FileConcepts,
    GitFacts, SourceChoice,
};
use serde::Deserialize;
use vault_validation::{PathChange, is_same_code};

/// The repository a made-up history is of.
const REPOSITORY: &str = "/repository";

/// What a `open_vault_evidence_states` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct EvidenceStatesAsked {
    pub(super) question: EvidenceQuestion,
    pub(super) history: Option<SentHistory>,
    pub(super) uncommitted: Option<HashSet<String>>,
}

/// What a `open_vault_doc_dates` line carries beside `at`.
#[derive(Debug, Deserialize)]
pub(super) struct DocDatesAsked {
    pub(super) question: DocDatesQuestion,
    pub(super) history: Option<SentHistory>,
    pub(super) uncommitted: Option<HashSet<String>>,
}

/// The history a question is answered by, and the notes that differ now when the question says.
pub(super) struct GitNow {
    pub(super) history: Arc<SentHistory>,
    pub(super) uncommitted: Option<HashSet<String>>,
}

/// What Git would say. A path it does not list is as `others` says, and without one was never
/// committed and is not on the disk.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(super) struct SentHistory {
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
            later_names: Vec::new(),
            differs_from_check: None,
        }
    }
}

impl GitNow {
    /// What Git would say of the folder's notes and of `cited`.
    fn facts(&self, rows: &EvidenceRows, cited: Vec<String>) -> GitFacts {
        let said = &*self.history;
        let change = |listed: &HashMap<String, SentChange>, path: &str| -> PathChange {
            listed.get(path).unwrap_or(&said.others).clone().into()
        };
        GitFacts {
            documents: rows
                .documents()
                .map(|path| (path.to_string(), change(&said.documents, path)))
                .collect(),
            code: vec![CodeFacts {
                source: CodeSource {
                    root: REPOSITORY.to_string(),
                    connected: false,
                    reached: true,
                    cited: false,
                },
                cited: cited
                    .into_iter()
                    .map(|path| {
                        let change = change(&said.cited, &path);
                        (path, change)
                    })
                    .collect(),
                baselines: None,
                is_cut_short: false,
            }],
            uncommitted: Some(
                self.uncommitted
                    .as_ref()
                    .unwrap_or(&said.uncommitted)
                    .clone(),
            ),
        }
    }

    /// The moved files whose text then and now differs only in comments, imports or layout.
    fn unchanged(&self) -> HashSet<(String, String)> {
        self.history
            .texts
            .iter()
            .filter(|texts| match (&texts.before, &texts.after) {
                (Some(before), Some(after)) => is_same_code(&texts.path, before, after),
                _ => false,
            })
            .map(|texts| (texts.commit.clone(), texts.path.clone()))
            .collect()
    }
}

pub(super) fn evidence_states(
    rows: &EvidenceRows,
    git: Option<&GitNow>,
    question: &EvidenceQuestion,
) -> EvidenceReply {
    let citing = match question {
        EvidenceQuestion::ConceptsOf {
            paths,
            from,
            project,
        } => {
            return FileConcepts::of(rows, &SourceChoice::default()).answer(
                &code_folders(),
                &[],
                paths,
                from.as_deref(),
                project.as_deref(),
            );
        }
        EvidenceQuestion::CodeFolders => {
            return EvidenceReply::CodeFolders {
                apart: Vec::new(),
                usual: ConceptCodeFolder::Ready {
                    root: REPOSITORY.to_string(),
                    is_compared: git.is_some(),
                },
            };
        }
        EvidenceQuestion::States | EvidenceQuestion::MovedCode => {
            CitingNotes::of_concepts(rows, &SourceChoice::default())
        }
        EvidenceQuestion::StaleNotes => CitingNotes::of_rechecked(rows, &SourceChoice::default()),
    };
    let cited = citing.cited_paths(AROUND);
    if cited.is_empty() && *question == EvidenceQuestion::States {
        return EvidenceReply::NoPaths;
    }
    let Some(git) = git else {
        return EvidenceReply::Unreadable;
    };
    let (facts, unchanged) = (git.facts(rows, cited), [git.unchanged()]);
    if *question == EvidenceQuestion::States {
        citing.states(&facts, &unchanged)
    } else {
        citing.stale_notes(&facts, &unchanged)
    }
}

pub(super) fn doc_dates(
    rows: &EvidenceRows,
    git: Option<&GitNow>,
    question: &DocDatesQuestion,
) -> DocDatesReply {
    let facts = git.map(|git| git.facts(rows, Vec::new()));
    evidence::doc_dates(rows, facts.as_ref(), question)
}

fn code_folders() -> CodeFolders {
    let mut folders = CodeFolders::default();
    folders.add(REPOSITORY, AROUND);
    folders.set_ontology(REPOSITORY);
    folders
}
