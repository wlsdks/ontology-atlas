//! What Git and the working tree say of the notes of the folder a window holds and of the code
//! they cite. `folder-answers` makes each answer; this asks Git, after the held folder is let go,
//! so a save never waits for it. The messages are typed there too;
//! `src/shared/lib/open-vault/evidence-protocol.ts` is generated from them (`bindings_tests.rs`).

#[cfg(test)]
mod bindings_tests;
mod shared_reads;
#[cfg(test)]
mod tests;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};

use folder_answers::evidence::{
    CitingNotes, DocDatesQuestion, DocDatesReply, EvidenceQuestion, EvidenceReply, EvidenceRows,
    GitFacts, cited_by, doc_dates,
};
use tauri::Manager as _;

use self::shared_reads::{Look, SharedReads};
use super::protocol::OpenVaultIdentity;
use super::session::HeldFolders;
use crate::blocking::run_blocking;
use crate::git::evidence::folder_history::{FolderHistory, folder_history};
use crate::git::kept_dates::KeptDates;

static READS: LazyLock<SharedReads<GitRead>> = LazyLock::new(SharedReads::default);

/// One folder at one revision, and what Git said of it.
struct GitRead {
    rows: EvidenceRows,
    citing: CitingNotes,
    /// `None` for a folder in no repository, and on a computer without Git.
    history: Option<FolderHistory>,
}

/// Answers how the notes of the folder held at `at` stand on the code they cite. `look` is the
/// page's count of the times it had Git read again: asks with one `look` share one read.
#[tauri::command]
pub(crate) async fn open_vault_evidence_states(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    look: u32,
    question: EvidenceQuestion,
) -> Result<EvidenceReply, String> {
    if let EvidenceQuestion::CitedBy { paths, project } = question {
        let (_, rows) = taken(&folders, webview.label(), at).await?;
        return run_blocking(move || Ok(cited_by(&rows, &paths, project.as_deref()))).await;
    }
    let Some(read) = read_git(&webview, &folders, at, look).await? else {
        return Ok(EvidenceReply::HistoryMoving);
    };
    let app = webview.app_handle().clone();
    run_blocking(move || Ok(evidence(&app.state::<KeptDates>(), &read, &question))).await
}

/// Answers when the notes of the folder held at `at` last changed. `look` as above.
#[tauri::command]
pub(crate) async fn open_vault_doc_dates(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    look: u32,
    question: DocDatesQuestion,
) -> Result<DocDatesReply, String> {
    if !question.asks_git() {
        let (_, rows) = taken(&folders, webview.label(), at).await?;
        return run_blocking(move || Ok(doc_dates(&rows, None, &question))).await;
    }
    let Some(read) = read_git(&webview, &folders, at, look).await? else {
        return Ok(DocDatesReply::HistoryMoving);
    };
    run_blocking(move || Ok(doc_dates(&read.rows, read.facts(), &question))).await
}

/// The read every screen of this window shares at `at` and `look`; `None` when history moved under
/// every attempt, which the next ask tries again.
async fn read_git(
    webview: &tauri::Webview,
    folders: &HeldFolders,
    at: OpenVaultIdentity,
    look: u32,
) -> Result<Option<Arc<GitRead>>, String> {
    let app = webview.app_handle().clone();
    let reading = async {
        let (root, rows) = taken(folders, webview.label(), at).await?;
        run_blocking(move || Ok(GitRead::of(&app.state::<KeptDates>(), &root, rows))).await
    };
    let look = Look {
        open_id: at.open_id,
        revision: at.revision,
        look,
    };
    READS.read(webview.label(), look, reading).await
}

/// What is read from the held folder in its turn: pointers to its rows, so the turn is short.
async fn taken(
    folders: &HeldFolders,
    window: &str,
    at: OpenVaultIdentity,
) -> Result<(PathBuf, EvidenceRows), String> {
    let taken = folders.ask(window, at, |folder| {
        Ok((folder.root_path().to_path_buf(), EvidenceRows::of(folder)))
    });
    Ok(taken.await?)
}

impl GitRead {
    /// `None` when history moved under every attempt.
    fn of(kept: &KeptDates, root: &Path, rows: EvidenceRows) -> Option<Self> {
        let citing = CitingNotes::of_concepts(&rows);
        let documents: Vec<String> = rows.documents().map(ToString::to_string).collect();
        let history = match folder_history(kept, root, &documents, &citing.cited_paths()) {
            Ok(history) => Some(history?),
            Err(cause) => {
                log::info!("notes are dated by their files: {cause}");
                None
            }
        };
        Some(Self {
            rows,
            citing,
            history,
        })
    }

    fn facts(&self) -> Option<&GitFacts> {
        self.history.as_ref().map(|history| &history.facts)
    }
}

fn evidence(kept: &KeptDates, read: &GitRead, question: &EvidenceQuestion) -> EvidenceReply {
    let rechecked;
    let citing = match question {
        EvidenceQuestion::States if read.citing.cited_paths().is_empty() => {
            return EvidenceReply::NoPaths;
        }
        EvidenceQuestion::States => &read.citing,
        EvidenceQuestion::StaleNotes => {
            rechecked = CitingNotes::of_rechecked(&read.rows);
            &rechecked
        }
        EvidenceQuestion::CitedBy { paths, project } => {
            return cited_by(&read.rows, paths, project.as_deref());
        }
    };
    let Some(history) = &read.history else {
        return EvidenceReply::Unreadable;
    };
    let unchanged: HashSet<_> = history.unchanged(kept, citing.moved_pairs(&history.facts));
    match question {
        EvidenceQuestion::StaleNotes => citing.stale_notes(&history.facts, &unchanged),
        _ => citing.states(&history.facts, &unchanged),
    }
}
