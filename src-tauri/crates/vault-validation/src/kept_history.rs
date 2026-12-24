//! What `validate_vault` learned from Git, kept for the next call until it can have changed.
//!
//! Dating the evidence is `git log` over every cited path (more than a second on a repository of a
//! few thousand commits), and dating the summaries is one `git log` per node. Both read committed
//! history only, so their answers hold while the history is what it was: the cache asks Git for
//! [`HistoryState`] (two cheap runs) and keeps an answer under it. Nothing about the working tree
//! is part of the key, because history never reads it. A read starts at the commit of that state, not
//! at `HEAD`, which can name another commit and the first one again before the read ends.
//!
//! The one thing that does read the working tree is whether a moved file differs only in comments,
//! imports or layout. That verdict is kept under the file's stamp, and a file written within two
//! seconds is not kept (see [`confined_files::FileStamp::is_settled_at`]), so an edit is never
//! missed.
//! A verdict that was not reached (a side unreadable or over budget) is never kept: another call
//! may read it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use confined_files::FileStamp;
use hardened_git::{CommitId, GitReadError, HistoryState, RepoPath, Repository};
use source_scan::{DatingCommit, MovedFile, WantedPath, date_paths, follow_moves};

use crate::node_revisions::{NodeRevisions, node_revisions};

/// Answers kept per kind, the last few asked: a session asks about one or two repositories.
const SLOTS: usize = 4;
/// Bytes the kept revision answers hold together, about 140,000 revisions; the oldest answer goes
/// first to make room, and one larger alone is read again each call.
const MAX_KEPT_REVISION_BYTES: usize = 16 * 1024 * 1024;
/// Verdicts kept on whether a moved file changed only cosmetically.
const MAX_KEPT_VERDICTS: usize = 8192;

type Revisions = Arc<NodeRevisions>;

struct DatingSlot {
    folder: PathBuf,
    state: HistoryState,
    max_commits: usize,
    wanted: Vec<(RepoPath, source_scan::Dating)>,
    dated: Arc<Vec<Option<DatingCommit>>>,
}

/// By the path a file is cited by, where it went.
type Moves = Arc<HashMap<RepoPath, MovedFile>>;

struct MovesSlot {
    folder: PathBuf,
    from: CommitId,
    max_commits: usize,
    gone: Vec<(RepoPath, CommitId)>,
    moves: Moves,
}

struct RevisionSlot {
    folder: PathBuf,
    state: HistoryState,
    scope: RepoPath,
    slugs: Vec<String>,
    revisions: Revisions,
    /// What the slot holds, [`NodeRevisions::held_bytes`] and the slugs asked.
    bytes: usize,
}

/// Where a moved file is compared: the folder the working files are rooted at, the commit that
/// dates the concept, and the cited name.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct VerdictKey {
    root: PathBuf,
    commit: String,
    path: String,
}

#[derive(Default)]
struct Kept {
    dating: Vec<DatingSlot>,
    moves: Vec<MovesSlot>,
    revisions: Vec<RevisionSlot>,
    verdicts: HashMap<VerdictKey, (FileStamp, bool)>,
}

/// One read handed back as it is: see [`KeptHistory::answering`].
struct Pinned {
    folder: PathBuf,
    scope: RepoPath,
    slugs: Vec<String>,
    revisions: Revisions,
}

/// The kept answers of one session.
#[derive(Default)]
pub struct KeptHistory {
    kept: Mutex<Kept>,
    pinned: Option<Pinned>,
}

fn locked(kept: &Mutex<Kept>) -> MutexGuard<'_, Kept> {
    kept.lock().unwrap_or_else(PoisonError::into_inner)
}

fn push_slot<T>(slots: &mut Vec<T>, slot: T) {
    if slots.len() >= SLOTS {
        slots.remove(0);
    }
    slots.push(slot);
}

/// [`push_slot`] that also drops the oldest until the slots, `slot` among them, hold at most
/// `max_bytes`; a slot over it alone is not kept.
fn push_slot_within<T>(slots: &mut Vec<T>, slot: T, bytes: fn(&T) -> usize, max_bytes: usize) {
    let added = bytes(&slot);
    if added > max_bytes {
        return;
    }
    while slots.len() >= SLOTS || slots.iter().map(bytes).sum::<usize>() + added > max_bytes {
        slots.remove(0);
    }
    slots.push(slot);
}

impl KeptHistory {
    /// A history that answers [`Self::node_revisions`] for exactly `slugs` in `scope` of
    /// `repository` with `revisions`, a read the caller already made, whatever state the history
    /// is in by then; any other ask is read as usual and kept for this value only. A rule asked
    /// after the read then judges the very read whose gaps the caller names, and Git is not run
    /// again, even when the read has a gap and so was not kept.
    pub fn answering(
        repository: &Repository,
        scope: &RepoPath,
        slugs: &[&str],
        revisions: Revisions,
    ) -> Self {
        Self {
            kept: Mutex::default(),
            pinned: Some(Pinned {
                folder: repository.folder().to_path_buf(),
                scope: scope.clone(),
                slugs: slugs.iter().map(ToString::to_string).collect(),
                revisions,
            }),
        }
    }

    /// [`date_paths`], kept under the history state. Asked again, with the same repository, paths
    /// and window, it is answered without running `git log`.
    pub fn dating(
        &self,
        repository: &Repository,
        wanted: &[WantedPath],
        max_commits: usize,
    ) -> Result<Arc<Vec<Option<DatingCommit>>>, GitReadError> {
        let asked: Vec<(RepoPath, source_scan::Dating)> = wanted
            .iter()
            .map(|path| (path.resolved.clone(), path.dating))
            .collect();
        let state = repository.history_state().ok();
        if let Some(state) = &state {
            let kept = locked(&self.kept);
            if let Some(slot) = kept.dating.iter().find(|slot| {
                slot.folder == repository.folder()
                    && slot.state == *state
                    && slot.max_commits == max_commits
                    && slot.wanted == asked
            }) {
                return Ok(Arc::clone(&slot.dated));
            }
        }
        let dated = Arc::new(date_paths(
            repository,
            state.as_ref().map(HistoryState::head),
            wanted,
            max_commits,
        )?);
        // History that moved while it was read is not what the state names: keep nothing.
        if let Some(state) =
            state.filter(|state| repository.history_state().ok().as_ref() == Some(state))
        {
            let mut kept = locked(&self.kept);
            push_slot(
                &mut kept.dating,
                DatingSlot {
                    folder: repository.folder().to_path_buf(),
                    state,
                    max_commits,
                    wanted: asked,
                    dated: Arc::clone(&dated),
                },
            );
        }
        Ok(dated)
    }

    /// [`follow_moves`] from the commit `HEAD` names or from `from`, kept for that commit: what a
    /// commit and those below it moved never changes. Nothing gone runs no Git.
    pub(crate) fn moves(
        &self,
        repository: &Repository,
        from: Option<&CommitId>,
        gone: &[(RepoPath, CommitId)],
        max_commits: usize,
    ) -> Result<Moves, GitReadError> {
        if gone.is_empty() {
            return Ok(Moves::default());
        }
        let from = match from {
            Some(from) => from.clone(),
            None => match repository.head()? {
                Some(head) => head,
                None => return Ok(Moves::default()),
            },
        };
        let is_asked = |slot: &&MovesSlot| {
            slot.folder == repository.folder()
                && slot.from == from
                && slot.max_commits == max_commits
                && slot.gone == gone
        };
        if let Some(slot) = locked(&self.kept).moves.iter().find(is_asked) {
            return Ok(Arc::clone(&slot.moves));
        }
        let moves = Arc::new(follow_moves(repository, &from, gone, max_commits)?);
        push_slot(
            &mut locked(&self.kept).moves,
            MovesSlot {
                folder: repository.folder().to_path_buf(),
                from,
                max_commits,
                gone: gone.to_vec(),
                moves: Arc::clone(&moves),
            },
        );
        Ok(moves)
    }

    /// [`node_revisions`], kept under the history state when every node was read: a run that
    /// failed or stopped once may finish the next time, so an answer with a gap is never the one
    /// kept.
    pub fn node_revisions(
        &self,
        repository: &Repository,
        scope: &RepoPath,
        slugs: &[&str],
        stop: &dyn Fn() -> bool,
    ) -> Revisions {
        if let Some(pinned) = self.pinned.as_ref().filter(|pinned| {
            pinned.folder == repository.folder()
                && pinned.scope == *scope
                && pinned
                    .slugs
                    .iter()
                    .map(String::as_str)
                    .eq(slugs.iter().copied())
        }) {
            return Arc::clone(&pinned.revisions);
        }
        let state = repository.history_state().ok();
        if let Some(state) = &state {
            let kept = locked(&self.kept);
            if let Some(slot) = kept.revisions.iter().find(|slot| {
                slot.folder == repository.folder()
                    && slot.state == *state
                    && slot.scope == *scope
                    && slot
                        .slugs
                        .iter()
                        .map(String::as_str)
                        .eq(slugs.iter().copied())
            }) {
                return Arc::clone(&slot.revisions);
            }
        }
        let revisions = Arc::new(node_revisions(
            repository,
            state.as_ref().map(HistoryState::head),
            scope,
            slugs,
            stop,
        ));
        if let Some(state) = state.filter(|state| {
            revisions.is_complete() && repository.history_state().ok().as_ref() == Some(state)
        }) {
            let slugs: Vec<String> = slugs.iter().map(ToString::to_string).collect();
            let bytes = revisions.held_bytes()
                + slugs
                    .iter()
                    .map(|slug| size_of::<String>() + slug.len())
                    .sum::<usize>();
            let mut kept = locked(&self.kept);
            push_slot_within(
                &mut kept.revisions,
                RevisionSlot {
                    folder: repository.folder().to_path_buf(),
                    state,
                    scope: scope.clone(),
                    slugs,
                    revisions: Arc::clone(&revisions),
                    bytes,
                },
                |slot| slot.bytes,
                MAX_KEPT_REVISION_BYTES,
            );
        }
        revisions
    }

    /// The verdict kept for this file at `stamp`, when the same file with the same stamp was judged.
    pub fn cosmetic_verdict(
        &self,
        root: &Path,
        commit: &str,
        path: &str,
        stamp: FileStamp,
    ) -> Option<bool> {
        let key = VerdictKey {
            root: root.to_path_buf(),
            commit: commit.to_string(),
            path: path.to_string(),
        };
        let kept = locked(&self.kept);
        kept.verdicts
            .get(&key)
            .filter(|(held, _)| *held == stamp)
            .map(|(_, unchanged)| *unchanged)
    }

    /// Keeps a verdict reached from both sides, under a stamp the caller took after the file had
    /// settled.
    pub fn keep_cosmetic_verdict(
        &self,
        root: &Path,
        commit: &str,
        path: &str,
        stamp: FileStamp,
        unchanged: bool,
    ) {
        let key = VerdictKey {
            root: root.to_path_buf(),
            commit: commit.to_string(),
            path: path.to_string(),
        };
        let mut kept = locked(&self.kept);
        if kept.verdicts.len() >= MAX_KEPT_VERDICTS {
            kept.verdicts.clear();
        }
        kept.verdicts.insert(key, (stamp, unchanged));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kept_answers_hold_at_most_the_byte_bound_and_one_past_it_alone_is_not_kept() {
        let bytes = |slot: &usize| *slot;
        let mut slots: Vec<usize> = Vec::new();
        for slot in [40, 30, 20] {
            push_slot_within(&mut slots, slot, bytes, 100);
        }
        assert_eq!(slots, [40, 30, 20]);
        push_slot_within(&mut slots, 60, bytes, 100);
        assert_eq!(slots, [20, 60], "the oldest go first until it fits");
        push_slot_within(&mut slots, 101, bytes, 100);
        assert_eq!(
            slots,
            [20, 60],
            "an answer past the bound alone is read again"
        );
        for slot in [1, 1, 1, 1] {
            push_slot_within(&mut slots, slot, bytes, 100);
        }
        assert_eq!(slots.len(), SLOTS);
    }

    #[test]
    fn a_pinned_read_answers_its_own_ask_and_nothing_else() {
        let missing = std::env::temp_dir().join("kept-history-pinned-no-repository");
        let repository = Repository::at(&missing);
        let scope = RepoPath::root();
        let read = Arc::new(NodeRevisions {
            unread: 1,
            unread_slugs: vec!["domains/b".to_string()],
            ..NodeRevisions::default()
        });
        let kept = KeptHistory::answering(
            &repository,
            &scope,
            &["domains/a", "domains/b"],
            Arc::clone(&read),
        );
        let same = kept.node_revisions(&repository, &scope, &["domains/a", "domains/b"], &|| false);
        assert!(Arc::ptr_eq(&same, &read), "the pinned read, not Git again");
        let other = kept.node_revisions(&repository, &scope, &["domains/a"], &|| false);
        assert!(!Arc::ptr_eq(&other, &read), "another ask is read");
        assert_eq!(other.unread_slugs, ["domains/a"]);
    }
}
