//! What Git and the working tree say of the notes of the folder a window holds and of the code
//! they cite. `folder-answers` makes each answer; this asks Git, after the held folder is let go,
//! so a save never waits for it. The messages are typed there too;
//! `src/shared/lib/open-vault/evidence-protocol.ts` is generated from them (`bindings_tests.rs`).

#[cfg(test)]
mod bindings_tests;
mod code_folders;
pub(super) mod places;
mod shared_reads;
#[cfg(test)]
mod tests;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};

use folder_answers::evidence::{
    CitingNotes, CodeFacts, ConceptCodeFolder, DocDatesQuestion, DocDatesReply, EvidenceQuestion,
    EvidenceReply, EvidenceRows, FileAnswer, FileConcepts, GitFacts, SourceChoice, doc_dates,
};
use name_match::narrowing::{ChangedWindow, GitMarks, GitUnknown};
use tauri::Manager as _;
use tokio::sync::OnceCell;

use self::code_folders::HeldCodeFolders;
use self::shared_reads::{Look, SharedReads};
use super::protocol::OpenVaultIdentity;
use super::session::HeldFolders;
use command_pool::run_blocking;
use document_recheck::{FolderHistory, KeptDates};
use git_calls::code_sources::CodeSources;

static READS: LazyLock<SharedReads<GitRead>> = LazyLock::new(SharedReads::default);
static DATES: LazyLock<SharedReads<DatesRead>> = LazyLock::new(SharedReads::default);
static CODE_FOLDERS: LazyLock<SharedReads<HeldCodeFolders>> = LazyLock::new(SharedReads::default);
static FILE_CONCEPTS: LazyLock<SharedReads<HeldFileConcepts>> = LazyLock::new(SharedReads::default);

/// One folder at one revision, and what Git said of its notes that cite code and of that code.
struct GitRead {
    citing: CitingNotes,
    rechecked: CitingNotes,
    /// `None` for a folder in no repository, and on a computer without Git.
    history: Option<FolderHistory>,
    /// Per concept, whether the recheck walk finds its cited code changed after its note: worked
    /// out once per read, the first time the palette asks.
    code_changed: OnceCell<Result<Arc<Vec<bool>>, GitUnknown>>,
}

/// The questions of [`EvidenceQuestion`] that Git answers.
enum GitEvidence {
    States,
    StaleNotes,
    MovedCode,
}

/// One folder at one revision: which concepts a file touches, and the code folders files lie in.
struct HeldFileConcepts {
    rows: EvidenceRows,
    concepts: FileConcepts,
    folders: Arc<HeldCodeFolders>,
}

/// One folder at one revision, and when each of its notes last changed. Apart from [`GitRead`], so
/// that how a concept stands on its code never waits for the date of a note that cites none.
struct DatesRead {
    rows: EvidenceRows,
    /// `None` as in [`GitRead::history`].
    facts: Option<GitFacts>,
}

/// Answers how the notes of the folder held at `at` stand on the code they cite. `look` is the
/// page's count of the times it had Git read again: asks with one `look` share one read.
#[tauri::command]
pub async fn open_vault_evidence_states(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    look: u32,
    question: EvidenceQuestion,
) -> Result<EvidenceReply, String> {
    let question = match question {
        EvidenceQuestion::ConceptsOf {
            paths,
            from,
            project,
        } => {
            let held = file_concepts(&folders, webview.label(), at, look).await?;
            // Without the read, as while history moves, a file is found by its name now alone.
            let read = read_git(&webview, &folders, at, look).await?;
            let answer = move || {
                let code = code_facts(read.as_deref());
                Ok(held.answer(code, &paths, from.as_deref(), project.as_deref()))
            };
            return run_blocking(answer).await;
        }
        EvidenceQuestion::CodeFolders => {
            let (root, rows) = taken(&folders, webview.label(), at).await?;
            return run_blocking(move || Ok(code_folders(&root, &rows))).await;
        }
        EvidenceQuestion::States => GitEvidence::States,
        EvidenceQuestion::StaleNotes => GitEvidence::StaleNotes,
        EvidenceQuestion::MovedCode => GitEvidence::MovedCode,
    };
    let Some(read) = read_git(&webview, &folders, at, look).await? else {
        return Ok(EvidenceReply::HistoryMoving);
    };
    let app = webview.app_handle().clone();
    run_blocking(move || Ok(evidence(&app.state::<Arc<KeptDates>>(), &read, &question))).await
}

fn code_folders(root: &Path, rows: &EvidenceRows) -> EvidenceReply {
    let code = CodeSources::of_any(root);
    rows.code_folders(&code.choice, |source| code.folder(source))
}

/// The folder the code of the concept at `slug` is looked for in, as its evidence reads it.
pub async fn concept_code_folder(
    folders: &HeldFolders,
    window: &str,
    at: OpenVaultIdentity,
    slug: String,
) -> Result<ConceptCodeFolder, String> {
    let (root, rows) = taken(folders, window, at).await?;
    run_blocking(move || {
        let code = CodeSources::of_any(&root);
        Ok(code.folder(rows.source_of(&slug, &code.choice)))
    })
    .await
}

/// Answers when the notes of the folder held at `at` last changed. `look` as above.
#[tauri::command]
pub async fn open_vault_doc_dates(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    look: u32,
    question: DocDatesQuestion,
) -> Result<DocDatesReply, String> {
    let Some(read) = read_dates(&webview, &folders, at, look).await? else {
        return Ok(DocDatesReply::HistoryMoving);
    };
    run_blocking(move || Ok(doc_dates(&read.rows, read.facts.as_ref(), &question))).await
}

/// The table files are looked up in, made once for each revision and `look`. The code folders are read
/// once for each `look`: no revision moves them, so a folder an agent is writing runs no Git. A kept
/// table is given only while the window holds the folder it is of.
async fn file_concepts(
    folders: &HeldFolders,
    window: &str,
    at: OpenVaultIdentity,
    look: u32,
) -> Result<Arc<HeldFileConcepts>, String> {
    let look = Look {
        open_id: at.open_id,
        revision: at.revision,
        look,
    };
    let (root, rows) = taken(folders, window, at).await?;
    let making = async {
        let reading = run_blocking(move || Ok(Some(HeldCodeFolders::of(&root))));
        let every_revision = Look {
            revision: 0,
            ..look
        };
        let read = CODE_FOLDERS.read(window, every_revision, reading);
        let folders = read.await?.ok_or("read-failed")?;
        run_blocking(move || {
            Ok(Some(HeldFileConcepts {
                concepts: FileConcepts::of(&rows, folders.choice()),
                rows,
                folders,
            }))
        })
        .await
    };
    let made = FILE_CONCEPTS.read(window, look, making).await?;
    made.ok_or_else(|| "read-failed".to_string())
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
        run_blocking(move || Ok(GitRead::of(&app.state::<Arc<KeptDates>>(), &root, &rows))).await
    };
    let look = Look {
        open_id: at.open_id,
        revision: at.revision,
        look,
    };
    READS.read(webview.label(), look, reading).await
}

/// As [`read_git`], when every note last changed. It waits for a read of the cited code that runs
/// for the same look, whose notes are then dated already.
async fn read_dates(
    webview: &tauri::Webview,
    folders: &HeldFolders,
    at: OpenVaultIdentity,
    look: u32,
) -> Result<Option<Arc<DatesRead>>, String> {
    let app = webview.app_handle().clone();
    let look = Look {
        open_id: at.open_id,
        revision: at.revision,
        look,
    };
    let reading = async {
        READS.wait_for_running(webview.label(), look).await;
        let (root, rows) = taken(folders, webview.label(), at).await?;
        run_blocking(move || Ok(DatesRead::of(&app.state::<Arc<KeptDates>>(), &root, rows))).await
    };
    DATES.read(webview.label(), look, reading).await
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

/// Whether a file named by its whole path has no concept, as one in a worktree not read yet has none.
fn leaves_a_file_open(answer: &EvidenceReply, paths: &[String], from: Option<&str>) -> bool {
    let EvidenceReply::ConceptsOf { files } = answer else {
        return false;
    };
    let mut files = files.iter().zip(paths);
    files.any(|(answer, path)| {
        let is_open = !matches!(answer, FileAnswer::Touches { .. });
        is_open && (from.is_some() || Path::new(path).is_absolute())
    })
}

impl HeldFileConcepts {
    fn answer(
        &self,
        code: &[CodeFacts],
        paths: &[String],
        from: Option<&str>,
        project: Option<&str>,
    ) -> EvidenceReply {
        self.folders.with_current(
            |folders| self.concepts.answer(folders, code, paths, from, project),
            |answer| !leaves_a_file_open(answer, paths, from),
        )
    }
}

/// `read` with the dates an earlier run of the app left in the folder's index, and its own left there.
fn read_beginning_where_it_ended(
    kept: &KeptDates,
    root: &Path,
    read: impl FnOnce() -> Result<Option<FolderHistory>, String>,
) -> Result<Option<FolderHistory>, String> {
    kept.recall(root, || {
        vault_index::read_kept_history(root).unwrap_or_else(|error| {
            log::info!("the dates of the last run are not read: {error}");
            None
        })
    });
    let history = read()?;
    if let Some(history) = &history {
        kept.write_down(root, history, |text| {
            vault_index::write_kept_history(root, text).unwrap_or_else(|error| {
                log::info!("the dates are not kept for the next start: {error}");
                false
            })
        });
    }
    Ok(history)
}

fn code_facts(read: Option<&GitRead>) -> &[CodeFacts] {
    let history = read.and_then(|read| read.history.as_ref());
    history.map_or(&[], |history| &history.facts.code)
}

impl GitRead {
    /// `None` when history moved under every attempt.
    fn of(kept: &KeptDates, root: &Path, rows: &EvidenceRows) -> Option<Self> {
        let (sources, choice) = match CodeSources::of(root) {
            Ok(code) => (Ok(code.sources), code.choice),
            Err(cause) => (Err(cause), SourceChoice::default()),
        };
        let citing = CitingNotes::of_concepts(rows, &choice);
        let rechecked = CitingNotes::of_rechecked(rows, &choice);
        let documents: HashSet<&str> = citing.documents().chain(rechecked.documents()).collect();
        let documents: Vec<String> = documents.into_iter().map(ToString::to_string).collect();
        let history = sources.and_then(|sources| {
            let cited = sources.into_iter().enumerate();
            let cited = cited.map(|(at, source)| (source, citing.cited_paths(at)));
            read_beginning_where_it_ended(kept, root, || {
                FolderHistory::read(kept, root, &documents, cited.collect())
            })
        });
        Some(Self {
            citing,
            rechecked,
            history: or_dated_by_files(history)?,
            code_changed: OnceCell::new(),
        })
    }
}

impl DatesRead {
    /// `None` when history moved under every attempt.
    fn of(kept: &KeptDates, root: &Path, rows: EvidenceRows) -> Option<Self> {
        let documents: Vec<String> = rows.documents().map(ToString::to_string).collect();
        let history = read_beginning_where_it_ended(kept, root, || {
            FolderHistory::of_notes(kept, root, &documents)
        });
        Some(Self {
            rows,
            facts: or_dated_by_files(history)?.map(|history| history.facts),
        })
    }
}

/// `None` when history moved under every attempt; `Some(None)` without a repository or Git.
#[expect(
    clippy::option_option,
    reason = "the outer None is asked again, the inner None is an answer"
)]
fn or_dated_by_files(
    history: Result<Option<FolderHistory>, String>,
) -> Option<Option<FolderHistory>> {
    match history {
        Ok(history) => Some(Some(history?)),
        Err(cause) => {
            log::info!("notes are dated by their files: {cause}");
            Some(None)
        }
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
    let (read, dates) = if wait {
        let read = read_git(webview, &folders, at, look.look).await?;
        (read, read_dates(webview, &folders, at, look.look).await?)
    } else {
        let shared = Look {
            open_id: at.open_id,
            revision: at.revision,
            look: look.look,
        };
        let read = READS.finished(webview.label(), shared);
        (read, DATES.finished(webview.label(), shared))
    };
    Ok(GitMarks {
        changed: dates.map_or(Err(GitUnknown::Reading), |dates| {
            changed_marks(&dates, look.now_ms)
        }),
        code_changed: match read {
            None => Err(GitUnknown::Reading),
            Some(read) => code_changed_marks(webview, at, &folders, read).await,
        },
    })
}

/// Per concept, the recheck walk's answer, worked out once for `read`.
async fn code_changed_marks(
    webview: &tauri::Webview,
    at: OpenVaultIdentity,
    folders: &HeldFolders,
    read: Arc<GitRead>,
) -> Result<Vec<bool>, GitUnknown> {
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
            run_blocking(move || {
                Ok(code_changed(
                    &app.state::<Arc<KeptDates>>(),
                    &read,
                    &sources,
                ))
            })
            .await
            .unwrap_or(Err(GitUnknown::Reading))
        })
        .await
        .clone();
    code_changed.map(|flags| flags.to_vec())
}

/// Per window, whether each concept changed in it; one past the end changed in none.
fn changed_marks(
    dates: &DatesRead,
    now_ms: i64,
) -> Result<[Vec<bool>; ChangedWindow::ALL.len()], GitUnknown> {
    let Some(facts) = &dates.facts else {
        return Err(GitUnknown::NoHistory);
    };
    Ok(ChangedWindow::ALL.map(|window| {
        let question = DocDatesQuestion::Recent {
            now_ms,
            days: Some(window.days()),
        };
        let mut flags: Vec<bool> = Vec::new();
        if let DocDatesReply::Recent { concepts, .. } =
            doc_dates(&dates.rows, Some(facts), &question)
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
    }))
}

/// Per concept, whether the recheck walk finds the code its own note cites changed after the
/// note; `not-compared` when no note cites code or Git cannot compare.
fn code_changed(
    kept: &KeptDates,
    read: &GitRead,
    sources: &[Option<Arc<str>>],
) -> Result<Arc<Vec<bool>>, GitUnknown> {
    if !read.citing.cite_code() || read.history.is_none() {
        return Err(GitUnknown::NotCompared);
    }
    let EvidenceReply::StaleNotes { notes } = evidence(kept, read, &GitEvidence::StaleNotes) else {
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

/// How the notes of `read` stand on the code they cite.
fn evidence(kept: &KeptDates, read: &GitRead, question: &GitEvidence) -> EvidenceReply {
    let citing = match question {
        GitEvidence::States if !read.citing.cite_code() => return EvidenceReply::NoPaths,
        GitEvidence::States | GitEvidence::MovedCode => &read.citing,
        GitEvidence::StaleNotes => &read.rechecked,
    };
    let Some(history) = &read.history else {
        return EvidenceReply::Unreadable;
    };
    let unchanged = history.unchanged(kept, citing.moved_pairs(&history.facts));
    match question {
        GitEvidence::StaleNotes | GitEvidence::MovedCode => {
            citing.stale_notes(&history.facts, &unchanged)
        }
        GitEvidence::States => citing.states(&history.facts, &unchanged),
    }
}
