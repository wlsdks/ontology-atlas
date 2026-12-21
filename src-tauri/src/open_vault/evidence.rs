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
use name_match::narrowing::{ChangedWindow, GitMarks, GitUnknown};
use tauri::Manager as _;
use tokio::sync::OnceCell;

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
    /// Per concept, whether the recheck walk finds its cited code changed after its note: worked
    /// out once per read, the first time the palette asks.
    code_changed: OnceCell<Result<Arc<Vec<bool>>, GitUnknown>>,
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
            code_changed: OnceCell::new(),
        })
    }

    fn facts(&self) -> Option<&GitFacts> {
        self.history.as_ref().map(|history| &history.facts)
    }
}

/// What Git said of the folder held at `at` for the palette's Changed and Code changed values,
/// from the read the window's other screens share at `look`. With `wait`, a read not made yet is
/// made and waited for; without, both values read `reading` until one has finished. A folder with
/// no history reads `no-history` for Changed; Code changed reads `not-compared` while no concept
/// cites code or Git cannot compare it, as the recheck line reads it.
pub(crate) async fn search_marks(
    webview: &tauri::Webview,
    at: OpenVaultIdentity,
    look: super::search::filters::GitLook,
    wait: bool,
) -> Result<GitMarks, String> {
    let folders = webview.state::<HeldFolders>();
    let read = if wait {
        read_git(webview, &folders, at, look.look).await?
    } else {
        let shared = Look {
            open_id: at.open_id,
            revision: at.revision,
            look: look.look,
        };
        READS.finished(webview.label(), shared)
    };
    let Some(read) = read else {
        return Ok(GitMarks::reading());
    };
    let code_changed = read
        .code_changed
        .get_or_init(|| async {
            let sources = folders
                .ask(webview.label(), at, |folder| {
                    Ok(folder
                        .concepts()
                        .iter()
                        .map(|concept| concept.has_own_document.then(|| concept.source.clone()))
                        .collect::<Vec<_>>())
                })
                .await;
            let Ok(sources) = sources else {
                return Err(GitUnknown::Reading);
            };
            let app = webview.app_handle().clone();
            let read = Arc::clone(&read);
            run_blocking(move || Ok(code_changed(&app.state::<KeptDates>(), &read, &sources)))
                .await
                .unwrap_or(Err(GitUnknown::Reading))
        })
        .await
        .clone();
    let changed = match read.facts() {
        None => Err(GitUnknown::NoHistory),
        Some(facts) => Ok(ChangedWindow::ALL.map(|window| {
            let question = DocDatesQuestion::Recent {
                now_ms: look.now_ms,
                days: Some(window.days()),
            };
            // A concept past the end changed in no window.
            let mut flags: Vec<bool> = Vec::new();
            if let DocDatesReply::Recent { concepts, .. } =
                doc_dates(&read.rows, Some(facts), &question)
            {
                for recent in concepts {
                    let at = recent.concept as usize;
                    if flags.len() <= at {
                        flags.resize(at + 1, false);
                    }
                    if let Some(flag) = flags.get_mut(at) {
                        *flag = true;
                    }
                }
            }
            flags
        })),
    };
    Ok(GitMarks {
        changed,
        code_changed: code_changed.map(|flags| flags.to_vec()),
    })
}

/// Per concept, whether the recheck walk finds the code its own note cites changed after the
/// note; `not-compared` when no note cites code or Git cannot compare.
fn code_changed(
    kept: &KeptDates,
    read: &GitRead,
    sources: &[Option<Arc<str>>],
) -> Result<Arc<Vec<bool>>, GitUnknown> {
    if read.citing.cited_paths().is_empty() || read.history.is_none() {
        return Err(GitUnknown::NotCompared);
    }
    let EvidenceReply::StaleNotes { notes } = evidence(kept, read, &EvidenceQuestion::StaleNotes)
    else {
        return Err(GitUnknown::NotCompared);
    };
    let stale: HashSet<&str> = notes.iter().map(|note| note.slug.as_str()).collect();
    Ok(Arc::new(
        sources
            .iter()
            .map(|source| source.as_deref().is_some_and(|slug| stale.contains(slug)))
            .collect(),
    ))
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
