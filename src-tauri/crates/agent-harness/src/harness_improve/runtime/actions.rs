//! What the page's commands do: mark the notice rendered, ask for a check, Keep and Undo through
//! the memory module, dismiss and restore a kind, choose a memory folder, and the Settings row.
//! Each takes a repository's real path the caller already checked is granted.

use super::super::analysis::raise;
use super::super::analysis::verdict::starting_point_for_keep;
use super::super::contract::{
    CheckInterval, DismissMode, ImproveSettings, Judgment, KeepWrite, KeptRow, Kind, LedgerKeep,
    Reason, Retention, Status, Verdict, WAIT_RULE, WriteError,
};
use super::super::memory::folders::{Looked, folder_path};
use super::super::memory::writes::Undone;
use super::check::{CheckEnd, FolderIndex, chosen_folder, prune, read_memory, run_check};
use super::env::random_bytes;
use super::schedule::Trigger;
use super::store::{PendingKeep, RepoState, repo_key};
use super::view::{kept_row, shown_proposals};
use super::{Runtime, clear_progress, progress};
use confined_files::Kept;
use confined_files::hex_digest as lower_hex;
use std::io;
use std::path::Path;

/// Fewer starting-point sessions than this read Not enough history for good.
const MIN_STARTING_SESSIONS: usize = 3;

/// `notice.firstCheck` rendered for `root`: from now on the thread may check it. The notice is the
/// consent that turns checks on, unless the person already chose (R-CFG-3). A repository kept for
/// a newer Atlas shows no notice, so one that arrives for it is no consent.
pub(crate) fn notice_shown(runtime: &Runtime, root: &Path) -> io::Result<()> {
    let _guard = runtime.lock();
    let key = repo_key(root);
    if runtime.store.keeps_for_newer_atlas(&key)? {
        return Ok(());
    }
    let mut state = runtime.store.state_or_new(&key, root)?;
    if let Err(error) = runtime.store.consent_from_notice() {
        (runtime.env.log)(&format!("harness improve: checks stay off: {error}"));
        (runtime.env.changed)(&key);
        return Err(error);
    }
    if state.notice_shown_at_ms.is_some() {
        return Ok(());
    }
    state.notice_shown_at_ms = Some(runtime.env.clock.now_ms());
    runtime.store.save_state(&key, &mut state)?;
    (runtime.env.changed)(&key);
    Ok(())
}

/// Check now: queues a check for the thread. A repository whose notice never rendered, or with
/// checks off, is not checked.
pub(crate) fn check_now(runtime: &Runtime, root: &Path) -> io::Result<bool> {
    let key = repo_key(root);
    let noticed = runtime
        .store
        .state(&key)?
        .is_some_and(|state| state.notice_shown_at_ms.is_some());
    if !runtime.env.supported || !noticed || !runtime.store.settings().checks_run() {
        return Ok(false);
    }
    runtime.request(&key);
    Ok(true)
}

/// Runs a Check now the thread took.
pub(crate) fn run_requested(runtime: &Runtime, key: &str) -> CheckEnd {
    if !runtime.env.supported {
        return CheckEnd::Skipped;
    }
    if progress(key).is_some_and(|running| running.kind == Status::Due) {
        clear_progress(key);
    }
    run_check(runtime, key, Trigger::Now)
}

/// What Keep and Undo answer when a store file could not be read or saved.
fn failed(_: io::Error) -> WriteError {
    WriteError::WriteFailed
}

/// The languages the note catalogue holds; Keep writes in no other.
const LOCALES: [&str; 4] = ["en", "ko", "ja", "zh"];

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Keep: writes `kind`'s note through the memory module, over the index the last check read
/// only, and freezes its starting point. Where that check found no memory folder, this press looks
/// for one and writes nothing.
pub(crate) fn keep(
    runtime: &Runtime,
    root: &Path,
    kind: Kind,
    locale: &str,
) -> Result<KeptRow, WriteError> {
    if !LOCALES.contains(&locale) {
        return Err(WriteError::WriteFailed);
    }
    let _guard = runtime.lock();
    let store = &runtime.store;
    let key = repo_key(root);
    settle_pending_locked(runtime, &key);
    let mut state = store
        .state(&key)
        .map_err(failed)?
        .ok_or(WriteError::WriteFailed)?;
    // Managed settings can arrive after the last check: Keep asks again, and the page follows.
    let managed = runtime.env.parts.managed(&*runtime.env.fs);
    if managed != state.managed {
        state.managed = managed;
        if store.save_state(&key, &mut state).is_ok() {
            (runtime.env.changed)(&key);
        }
    }
    if managed {
        return Err(WriteError::Managed);
    }
    if state.memory_folders.is_empty() {
        look_for_memory(runtime, root, &mut state);
        if state.memory_folders.is_empty() {
            return Err(WriteError::NoMemoryFolder);
        }
        store.save_state(&key, &mut state).map_err(failed)?;
        (runtime.env.changed)(&key);
        // The person has not seen this folder: the page shows it, and the next press writes there.
        let is_settled = state.memory_folders.iter().any(|folder| folder.chosen);
        return Err(if is_settled {
            WriteError::MemoryFolderFound
        } else {
            WriteError::Held
        });
    }
    if state.held.contains(&kind) {
        return Err(WriteError::Held);
    }
    let mut ledger = store.ledger(&key).map_err(failed)?;
    let findings = store.findings(&key).map_err(failed)?;
    let dismissed = store.dismissed(&key).map_err(failed)?;
    let (shown, _) = shown_proposals(
        findings.as_ref().map_or(&[], |found| &found.proposals),
        &ledger,
        &dismissed.dismissed,
        &state.held,
    );
    let proposal = shown
        .iter()
        .find(|proposal| proposal.kind == kind)
        .ok_or(WriteError::Held)?;
    let folders = state.folders_for_a_keep();
    // Without a chosen memory folder, a proposal waits for the person's choice.
    let folder = folders
        .iter()
        .find(|folder| folder.chosen)
        .ok_or(WriteError::Held)?;
    let index_sha256 = state
        .folder_indexes
        .iter()
        .find(|index| index.id == folder.id)
        .and_then(|index| index.sha256.clone());
    let versions = store.versions(&key).map_err(failed)?;

    let now = runtime.env.clock.now_ms();
    let point = starting_point_for_keep(&ledger.sessions, proposal, now);
    let judgment = (point.sessions < MIN_STARTING_SESSIONS).then_some(Judgment {
        kind: Verdict::NotEnough,
        low: None,
        high: None,
        sessions: 0,
    });
    let planned = LedgerKeep {
        keep_id: lower_hex(&random_bytes::<8>()),
        at_ms: now,
        kind,
        starting_point: point,
        write: KeepWrite {
            memory_folder: folder_path(folder),
            note_file: kind.note_file().to_owned(),
            ..KeepWrite::default()
        },
        judgment,
        undone_at_ms: None,
        wait_rule: WAIT_RULE,
    };
    // Saved before the first byte reaches the memory folder: an app that ends inside the write
    // leaves this row for the next look or check to complete or reverse.
    state.pending_keep = Some(PendingKeep {
        keep: planned.clone(),
        locale: locale.to_owned(),
    });
    store.save_state(&key, &mut state).map_err(failed)?;
    let written = runtime.env.parts.keep(
        &folder_path(folder),
        &versions,
        kind,
        locale,
        managed,
        index_sha256.as_deref(),
    );
    state.pending_keep = None;
    let write = match written {
        Ok(write) => write,
        Err(error) => {
            save_or_log(runtime, &key, &mut state);
            return Err(error);
        }
    };
    let kept = LedgerKeep { write, ..planned };
    ledger.keeps.push(kept.clone());
    if store.save_ledger(&key, &mut ledger).is_err() {
        // A Keep the ledger cannot hold could never be undone from the page: reverse it now.
        let _ = runtime.env.parts.undo(&kept.write, &versions);
        save_or_log(runtime, &key, &mut state);
        return Err(WriteError::WriteFailed);
    }
    if !kept.write.index_sha256.is_empty() {
        own_index(
            &mut state,
            &folder.id,
            Some(kept.write.index_sha256.clone()),
        );
    }
    save_or_log(runtime, &key, &mut state);
    (runtime.env.changed)(&key);
    Ok(kept_row(&kept, &ledger, &state.edited))
}

/// Claude Code makes the folder the first time it remembers something, which may be after the last
/// check; Keep's refusal asks the person to press again then.
fn look_for_memory(runtime: &Runtime, root: &Path, state: &mut RepoState) {
    let env = &runtime.env;
    let homes = (env.homes)(&*env.fs);
    let memory = read_memory(env, &homes, root, state.chosen_folder.as_deref());
    state.memory_folders = memory.folders;
    state.folder_indexes = memory.indexes;
    state.held = memory.held;
}

/// Completes or reverses a Keep the app ended inside, as the next look, check or command finds
/// it: the ledger takes it when the index holds Atlas's line; otherwise its note goes while its
/// bytes are still Atlas's. Either way no note is left that Undo cannot reach.
pub(crate) fn settle_pending(runtime: &Runtime, key: &str) {
    let _guard = runtime.lock();
    settle_pending_locked(runtime, key);
}

/// Settles every granted repository's ended Keep before Delete or forgetting removes the versions
/// and rows its settling reads; a caller holds the store's lock.
pub(crate) fn settle_every_pending_locked(runtime: &Runtime) {
    for (key, repo) in runtime.store.repos() {
        if repo.pending_keep.is_some() && (runtime.env.granted)(Path::new(&repo.root)) {
            settle_pending_locked(runtime, &key);
        }
    }
}

/// `settle_pending` for a caller that holds the store's lock.
pub(crate) fn settle_pending_locked(runtime: &Runtime, key: &str) {
    let store = &runtime.store;
    let Ok(Some(mut state)) = store.state(key) else {
        return;
    };
    let Some(pending) = state.pending_keep.clone() else {
        return;
    };
    // A store that cannot be read now leaves the row for the next look, as a folder does below.
    let Ok(mut ledger) = store.ledger(key) else {
        return;
    };
    if !ledger
        .keeps
        .iter()
        .any(|keep| keep.keep_id == pending.keep.keep_id)
    {
        let Ok(versions) = store.versions(key) else {
            return;
        };
        let settled = runtime.env.parts.settle(
            &pending.keep.write.memory_folder,
            &versions,
            pending.keep.kind,
            &pending.locale,
        );
        match settled {
            Ok(Some(write)) => {
                ledger.keeps.push(LedgerKeep {
                    write,
                    ..pending.keep
                });
                if store.save_ledger(key, &mut ledger).is_err() {
                    return;
                }
            }
            Ok(None) => {}
            // The folder could not be read now: the row waits for the next look.
            Err(_) => return,
        }
    }
    state.pending_keep = None;
    if store.save_state(key, &mut state).is_ok() {
        (runtime.env.changed)(key);
    }
}

fn save_or_log(runtime: &Runtime, key: &str, state: &mut Kept<RepoState>) {
    if let Err(error) = runtime.store.save_state(key, state) {
        (runtime.env.log)(&format!(
            "harness improve: state not saved ({:?})",
            Reason::from_io(&error)
        ));
    }
}

/// Undo of a Keep. A note the person edited stays; only its index line goes (`noteEdited`).
pub(crate) fn undo(runtime: &Runtime, root: &Path, keep_id: &str) -> Result<(), WriteError> {
    let _guard = runtime.lock();
    let store = &runtime.store;
    let key = repo_key(root);
    if store.keeps_for_newer_atlas(&key).map_err(failed)? {
        return Err(WriteError::WriteFailed);
    }
    settle_pending_locked(runtime, &key);
    let mut ledger = store.ledger(&key).map_err(failed)?;
    let index = ledger
        .keeps
        .iter()
        .position(|keep| keep.keep_id == keep_id && keep.undone_at_ms.is_none())
        .ok_or(WriteError::UndoChanged)?;
    let versions = store.versions(&key).map_err(failed)?;
    let write = ledger
        .keeps
        .get(index)
        .map(|keep| keep.write.clone())
        .ok_or(WriteError::UndoChanged)?;
    let Undone {
        result: undone,
        index_left,
    } = runtime.env.parts.undo(&write, &versions);
    if let (Some(left), Ok(Some(mut state))) = (index_left, store.state(&key)) {
        let folder_id = state
            .memory_folders
            .iter()
            .find(|folder| folder_path(folder) == write.memory_folder)
            .map(|folder| folder.id.clone());
        if let Some(folder_id) = folder_id {
            own_index(&mut state, &folder_id, left);
            save_or_log(runtime, &key, &mut state);
        }
    }
    if matches!(undone, Ok(()) | Err(WriteError::NoteEdited)) {
        if let Some(keep) = ledger.keeps.get_mut(index) {
            keep.undone_at_ms = Some(runtime.env.clock.now_ms());
        }
        store.save_ledger(&key, &mut ledger).map_err(failed)?;
        (runtime.env.changed)(&key);
    }
    undone
}

/// Records the index Atlas's own write left in `folder_id`, so the next Keep writes over it rather
/// than refuse it as the person's change. The caller saves `state` under the store's lock.
fn own_index(state: &mut RepoState, folder_id: &str, sha256: Option<String>) {
    state.index_writes = state.index_writes.saturating_add(1);
    let own = FolderIndex {
        id: folder_id.to_string(),
        sha256,
        written: state.index_writes,
    };
    match state
        .folder_indexes
        .iter_mut()
        .find(|index| index.id == folder_id)
    {
        Some(index) => *index = own,
        None => state.folder_indexes.push(own),
    }
}

/// Dismiss: Not now hides `kind` until its net share grows by half (a second Not now, to at
/// least 4%); Never stops it for this repository.
pub(crate) fn dismiss(
    runtime: &Runtime,
    root: &Path,
    kind: Kind,
    mode: DismissMode,
) -> io::Result<()> {
    let _guard = runtime.lock();
    let store = &runtime.store;
    let key = repo_key(root);
    let share = store
        .findings(&key)?
        .and_then(|findings| {
            findings
                .proposals
                .iter()
                .find(|proposal| proposal.kind == kind)
                .map(|proposal| proposal.net_share)
        })
        .unwrap_or(0.0);
    let mut file = store.dismissed(&key)?;
    let now = runtime.env.clock.now_ms();
    let dismissal = raise::dismiss(kind, mode, now, share, &file.dismissed);
    file.dismissed.retain(|entry| entry.kind != kind);
    file.dismissed.push(dismissal);
    store.save_dismissed(&key, &mut file)?;
    (runtime.env.changed)(&key);
    Ok(())
}

/// Restore: `kind` shows again as the next check raises it.
pub(crate) fn restore(runtime: &Runtime, root: &Path, kind: Kind) -> io::Result<()> {
    let _guard = runtime.lock();
    let key = repo_key(root);
    let mut file = runtime.store.dismissed(&key)?;
    file.dismissed.retain(|entry| entry.kind != kind);
    runtime.store.save_dismissed(&key, &mut file)?;
    (runtime.env.changed)(&key);
    Ok(())
}

/// The person's memory folder among several the last check found.
pub(crate) fn choose_memory_folder(runtime: &Runtime, root: &Path, folder_id: &str) -> bool {
    let _guard = runtime.lock();
    let key = repo_key(root);
    let Ok(Some(mut state)) = runtime.store.state(&key) else {
        return false;
    };
    if !state
        .memory_folders
        .iter()
        .any(|folder| folder.id == folder_id)
    {
        return false;
    }
    state.chosen_folder = Some(folder_id.to_string());
    chosen_folder(
        &mut state.memory_folders,
        Some(folder_id),
        Looked::Everywhere,
    );
    if runtime.store.save_state(&key, &mut state).is_err() {
        return false;
    }
    (runtime.env.changed)(&key);
    true
}

/// The Settings row: the switch, retention, the store's size and Claude Code's own retention
/// as the last check read it.
pub(crate) fn settings(runtime: &Runtime) -> ImproveSettings {
    let settings = runtime.store.settings();
    let (total_bytes, repo_count) = runtime.store.size();
    ImproveSettings {
        enabled: settings.shown_on(),
        retention: settings.retention(),
        interval: settings.interval(),
        total_bytes,
        repo_count,
        claude_cleanup_days: runtime
            .store
            .repos()
            .into_iter()
            .find_map(|(_, state)| state.cleanup_days),
    }
}

fn changed_every_repo(runtime: &Runtime) {
    for (key, _) in runtime.store.repos() {
        (runtime.env.changed)(&key);
    }
}

pub(crate) fn set_enabled(runtime: &Runtime, enabled: bool) -> io::Result<()> {
    let _guard = runtime.lock();
    runtime.store.choose(enabled)?;
    if !enabled {
        for (key, mut state) in runtime.store.repos() {
            // A check running now keeps nothing it read.
            runtime.bump(&key);
            if progress(&key).is_some_and(|running| running.kind == Status::Due) {
                clear_progress(&key);
            }
            if state.due_at_ms.take().is_some() {
                runtime.store.save_state(&key, &mut state)?;
            }
        }
    }
    changed_every_repo(runtime);
    Ok(())
}

/// Sets how often a check may start; the next 60 s look applies it.
pub(crate) fn set_interval(runtime: &Runtime, interval: CheckInterval) -> io::Result<()> {
    let _guard = runtime.lock();
    let mut settings = runtime.store.settings_or_create()?;
    settings.interval = interval;
    runtime.store.save_settings(&mut settings)?;
    changed_every_repo(runtime);
    Ok(())
}

/// Sets how long rows stay after their session file is gone, and applies it at once.
/// A running check discards its read, which the new retention may not have pruned.
pub(crate) fn set_retention(runtime: &Runtime, retention: Retention) -> io::Result<()> {
    let _guard = runtime.lock();
    let mut settings = runtime.store.settings_or_create()?;
    settings.retention = retention;
    runtime.store.save_settings(&mut settings)?;
    let now = runtime.env.clock.now_ms();
    for (key, _) in runtime.store.repos() {
        runtime.bump(&key);
        let mut ledger = runtime.store.ledger(&key)?;
        let before = ledger.sessions.len();
        prune(&mut ledger, retention, now);
        if ledger.sessions.len() != before {
            runtime.store.save_ledger(&key, &mut ledger)?;
        }
        (runtime.env.changed)(&key);
    }
    Ok(())
}

/// Settings' Delete: every repository's, one of a newer Atlas included.
pub(crate) fn delete_history(runtime: &Runtime) -> io::Result<()> {
    let _guard = runtime.lock();
    settle_every_pending_locked(runtime);
    let keys = runtime.store.keys()?;
    for key in &keys {
        runtime.bump(key);
    }
    let deleted = runtime.store.delete_history();
    for key in &keys {
        (runtime.env.changed)(key);
    }
    deleted
}
