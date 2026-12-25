//! Commit dates of paths, kept while the history they were read from stands.
//!
//! Dating is one `git log` per 512 paths, over as many as 3,000 commits, or one for a folder that
//! holds more of them than that. It reads committed history
//! only, so a date holds until [`HistoryState`] changes: the MCP server's rule
//! (`crates/vault-validation/src/kept_history.rs`). Dates are kept per path and not per request,
//! because the page asks for new paths alone. A walk starts at the commit its state names and not at
//! `HEAD`, which may move and come back; nothing read while any other part moved is kept.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use confined_files::FileStamp;
use hardened_git::{CommitId, GitReadError, GitRunError, HistoryState, RepoPath, Repository};
use source_scan::{
    DATING_WINDOW_COMMITS, Dating, DatingCommit, MAX_DATED_PATHS, MovedFile, WantedPath,
    date_crowded_folders, follow_moves,
};
use vault_validation::EvidencePair;

#[cfg(test)]
mod tests;

/// Paths kept in all repositories together.
pub(super) const MAX_KEPT_PATHS: usize = 100_000;
/// What the kept paths and commits hold together: a page may send names of any length.
const MAX_KEPT_BYTES: usize = 32 * 1024 * 1024;
/// Files read to tell whether more than comments, imports or layout changed, in one repository.
const MAX_KEPT_VERDICTS: usize = 20_000;
/// Files that left the path they are cited by, in one repository.
const MAX_KEPT_MOVES: usize = 20_000;
/// Repositories kept, the last few asked: a session opens one or two.
const MAX_KEPT_REPOSITORIES: usize = 4;
/// `git log` runs at once, so a first read of a large folder leaves cores for the screen.
const WALK_THREADS: usize = 4;

/// One walk over history for at most [`MAX_DATED_PATHS`] paths, as `source_scan::date_paths` does it.
pub(super) type Walk<'a> = &'a (
        dyn Fn(
    &Repository,
    &CommitId,
    &[WantedPath],
) -> Result<Vec<Option<DatingCommit>>, GitReadError>
            + Sync
    );

/// `None` is an answer: nothing in the window touched the path.
type KeptDate = Option<Arc<DatingCommit>>;

struct KeptRepository {
    root: PathBuf,
    state: HistoryState,
    id: u64,
    documents: HashMap<RepoPath, KeptDate>,
    code: HashMap<RepoPath, KeptDate>,
    /// Each commit once, however many paths it dates.
    commits: HashMap<CommitId, Arc<DatingCommit>>,
    /// Whether a file differs only in comments, imports or layout from a commit's, as it was when
    /// it had the stamp.
    verdicts: HashMap<EvidencePair, (FileStamp, bool)>,
    /// By the path a file left, where it went; `None` for one no commit moved.
    moves: HashMap<RepoPath, Option<Arc<MovedFile>>>,
    bytes: usize,
}

impl KeptRepository {
    fn new(root: &Path, state: HistoryState, id: u64) -> Self {
        Self {
            root: root.to_path_buf(),
            state,
            id,
            documents: HashMap::new(),
            code: HashMap::new(),
            commits: HashMap::new(),
            verdicts: HashMap::new(),
            moves: HashMap::new(),
            bytes: 0,
        }
    }

    fn dates(&self, dating: Dating) -> &HashMap<RepoPath, KeptDate> {
        match dating {
            Dating::FirstCommitWithPresentBytes => &self.documents,
            Dating::NewestCommit => &self.code,
        }
    }

    fn paths(&self) -> usize {
        self.documents.len() + self.code.len()
    }

    fn insert(&mut self, path: &WantedPath, date: Option<DatingCommit>) {
        let shared = date.map(|date| {
            Arc::clone(self.commits.entry(date.commit.clone()).or_insert_with(|| {
                self.bytes += bytes_of_commit(&date);
                Arc::new(date)
            }))
        });
        self.bytes += bytes_of_path(path);
        match path.dating {
            Dating::FirstCommitWithPresentBytes => &mut self.documents,
            Dating::NewestCommit => &mut self.code,
        }
        .insert(path.resolved.clone(), shared);
    }
}

fn bytes_of_path(path: &WantedPath) -> usize {
    size_of::<(RepoPath, KeptDate)>() + path.resolved.as_str().len()
}

fn bytes_of_commit(date: &DatingCommit) -> usize {
    size_of::<(CommitId, Arc<DatingCommit>)>()
        + size_of::<DatingCommit>()
        + 2 * date.commit.as_str().len()
        + date.committed_at.len()
}

/// The dates of the wanted paths, in order, under one history.
pub(super) struct DatesUnder {
    /// The history [`KeptDates::verdict`] takes; `None` when these dates may not be kept (no commit
    /// yet, or a read that did not finish).
    pub(super) history: Option<u64>,
    pub(super) dates: Vec<KeptDate>,
}

/// The kept dates of this run of the app.
pub struct KeptDates {
    repositories: Mutex<Vec<KeptRepository>>,
    last_id: AtomicU64,
    max_paths: usize,
    max_bytes: usize,
}

impl Default for KeptDates {
    fn default() -> Self {
        Self::holding(MAX_KEPT_PATHS, MAX_KEPT_BYTES)
    }
}

impl KeptDates {
    fn holding(max_paths: usize, max_bytes: usize) -> Self {
        Self {
            repositories: Mutex::default(),
            last_id: AtomicU64::new(0),
            max_paths,
            max_bytes,
        }
    }

    /// Dates `wanted` under the history as it is now, walking only for paths not dated under it.
    /// `None` when it moved during the walk: the caller then asks again for everything. `Err` only
    /// when `git` cannot start.
    pub(super) fn dates_under(
        &self,
        repository: &Repository,
        wanted: &[WantedPath],
        walk: Walk<'_>,
    ) -> Result<Option<DatesUnder>, GitReadError> {
        let state = match repository.history_state() {
            Ok(state) => state,
            Err(GitReadError::Run(GitRunError::Spawn(cause))) => {
                return Err(GitReadError::Run(GitRunError::Spawn(cause)));
            }
            Err(_) => return without_history(repository, wanted, walk).map(Some),
        };
        let found = self.kept_under(repository.folder(), &state, wanted);
        let missing: Vec<WantedPath> = wanted
            .iter()
            .zip(&found)
            .filter(|(_, date)| date.is_none())
            .map(|(path, _)| path.clone())
            .collect();
        let walked = walk_every(repository, state.head(), &missing, walk)?;
        if !missing.is_empty() && repository.history_state().ok().as_ref() != Some(&state) {
            return Ok(None);
        }
        let finished = walked.iter().all(Option::is_some);
        let id = self.keep(repository.folder(), &state, &missing, &walked);
        let mut fresh = walked.into_iter();
        let dates = found
            .into_iter()
            .map(|kept| match kept {
                Some(date) => date,
                None => fresh.next().flatten().flatten().map(Arc::new),
            })
            .collect();
        Ok(Some(DatesUnder {
            history: finished.then_some(id),
            dates,
        }))
    }

    /// Where each of `gone` went, read under `history` and kept
    /// beside its dates. Dates that are no longer kept answer nothing.
    pub(super) fn moves(
        &self,
        history: u64,
        repository: &Repository,
        gone: &[RepoPath],
    ) -> Result<HashMap<RepoPath, Arc<MovedFile>>, GitReadError> {
        let (head, known, unread) = {
            let repositories = self.locked();
            let Some(kept) = repositories.iter().find(|kept| kept.id == history) else {
                return Ok(HashMap::new());
            };
            let (known, unread): (Vec<&RepoPath>, Vec<&RepoPath>) =
                gone.iter().partition(|path| kept.moves.contains_key(*path));
            let known: Vec<_> = known
                .into_iter()
                .filter_map(|path| {
                    Some((path.clone(), Arc::clone(kept.moves.get(path)?.as_ref()?)))
                })
                .collect();
            let unread: Vec<RepoPath> = unread.into_iter().cloned().collect();
            (kept.state.head().clone(), known, unread)
        };
        let found: HashMap<RepoPath, Arc<MovedFile>> =
            follow_moves(repository, &head, &unread, DATING_WINDOW_COMMITS)?
                .into_iter()
                .map(|(path, moved)| (path, Arc::new(moved)))
                .collect();
        let mut repositories = self.locked();
        let Some(kept) = repositories.iter_mut().find(|kept| kept.id == history) else {
            return Ok(HashMap::new());
        };
        if kept.moves.len() + unread.len() > MAX_KEPT_MOVES {
            kept.moves.clear();
        }
        for path in unread {
            let moved = found.get(&path).map(Arc::clone);
            kept.moves.insert(path, moved);
        }
        Ok(found.into_iter().chain(known).collect())
    }

    /// Whether the file of `pair` was found unchanged by reading it under `history`,
    /// when it had `stamp`.
    pub(super) fn verdict(
        &self,
        history: u64,
        pair: &EvidencePair,
        stamp: FileStamp,
    ) -> Option<bool> {
        let repositories = self.locked();
        let kept = repositories.iter().find(|kept| kept.id == history)?;
        let (judged_at, is_unchanged) = kept.verdicts.get(pair)?;
        (*judged_at == stamp).then_some(*is_unchanged)
    }

    /// Keeps `verdicts` beside the dates read under `history`, when those are still kept. Past the
    /// bound the older ones are dropped, and read again when asked.
    pub(super) fn keep_verdicts(
        &self,
        history: u64,
        verdicts: Vec<(EvidencePair, FileStamp, bool)>,
    ) {
        let mut repositories = self.locked();
        let Some(kept) = repositories.iter_mut().find(|kept| kept.id == history) else {
            return;
        };
        if kept.verdicts.len() + verdicts.len() > MAX_KEPT_VERDICTS {
            kept.verdicts.clear();
        }
        kept.verdicts.extend(
            verdicts
                .into_iter()
                .take(MAX_KEPT_VERDICTS)
                .map(|(pair, stamp, is_unchanged)| (pair, (stamp, is_unchanged))),
        );
    }

    fn locked(&self) -> MutexGuard<'_, Vec<KeptRepository>> {
        self.repositories
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// What is kept of `wanted` under `state`; `None` for a path never read under it.
    fn kept_under(
        &self,
        root: &Path,
        state: &HistoryState,
        wanted: &[WantedPath],
    ) -> Vec<Option<KeptDate>> {
        let repositories = self.locked();
        let kept = repositories
            .iter()
            .find(|kept| kept.root == root && kept.state == *state);
        wanted
            .iter()
            .map(|path| kept?.dates(path.dating).get(&path.resolved).cloned())
            .collect()
    }

    #[expect(
        clippy::option_option,
        reason = "the outer None is not asked or not read, the inner None is asked and empty"
    )]
    /// Keeps what was read under `state` and drops what the same repository kept under another
    /// history. The least recently asked repository makes room; a path past the bounds is left out
    /// and dated again when asked.
    fn keep(
        &self,
        root: &Path,
        state: &HistoryState,
        paths: &[WantedPath],
        walked: &[Option<Option<DatingCommit>>],
    ) -> u64 {
        let mut repositories = self.locked();
        let same = repositories
            .iter()
            .position(|kept| kept.root == root && kept.state == *state);
        let mut current = if let Some(at) = same {
            repositories.remove(at)
        } else {
            repositories.retain(|kept| kept.root != root);
            let id = self.last_id.fetch_add(1, Ordering::Relaxed) + 1;
            KeptRepository::new(root, state.clone(), id)
        };
        if repositories.len() >= MAX_KEPT_REPOSITORIES {
            repositories.remove(0);
        }
        for (path, date) in paths.iter().zip(walked) {
            let Some(date) = date else { continue };
            let added = bytes_of_path(path) + date.as_ref().map_or(0, bytes_of_commit);
            let fits = |others: &[KeptRepository]| {
                let paths: usize = others.iter().map(KeptRepository::paths).sum();
                let bytes: usize = others.iter().map(|kept| kept.bytes).sum();
                paths + current.paths() < self.max_paths
                    && bytes + current.bytes + added <= self.max_bytes
            };
            while !repositories.is_empty() && !fits(&repositories) {
                repositories.remove(0);
            }
            if !fits(&repositories) {
                break;
            }
            // Two asks may have walked for one path at once.
            if !current.dates(path.dating).contains_key(&path.resolved) {
                current.insert(path, date.clone());
            }
        }
        let id = current.id;
        repositories.push(current);
        id
    }
}

/// A branch with no commit dates nothing without a walk. Any other history whose state could not be
/// read is dated, and the answer is not kept.
fn without_history(
    repository: &Repository,
    wanted: &[WantedPath],
    walk: Walk<'_>,
) -> Result<DatesUnder, GitReadError> {
    let dates = if let Ok(Some(head)) = repository.head() {
        walk_every(repository, &head, wanted, walk)?
            .into_iter()
            .map(|date| date.flatten().map(Arc::new))
            .collect()
    } else {
        vec![None; wanted.len()]
    };
    Ok(DatesUnder {
        history: None,
        dates,
    })
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
/// Asks a crowded folder as a folder and walks for the rest of `wanted` 512 at a time. A path whose walk did not
/// finish is `None`; `Err` only when `git` cannot start.
fn walk_every(
    repository: &Repository,
    from: &CommitId,
    wanted: &[WantedPath],
    walk: Walk<'_>,
) -> Result<Vec<Option<Option<DatingCommit>>>, GitReadError> {
    let crowded = match date_crowded_folders(repository, from, wanted) {
        Ok(crowded) => crowded,
        Err(GitReadError::Run(GitRunError::Spawn(cause))) => {
            return Err(GitReadError::Run(GitRunError::Spawn(cause)));
        }
        Err(_) => return walk_in_chunks(repository, from, wanted, walk),
    };
    let paths: Vec<WantedPath> = crowded
        .open
        .iter()
        .filter_map(|place| wanted.get(*place).cloned())
        .collect();
    let walked = walk_in_chunks(repository, from, &paths, walk)?;
    let mut dates: Vec<Option<Option<DatingCommit>>> =
        crowded.dates.into_iter().map(Some).collect();
    for (place, date) in crowded.open.into_iter().zip(walked) {
        if let Some(slot) = dates.get_mut(place) {
            *slot = date;
        }
    }
    Ok(dates)
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
/// Walks for `wanted` 512 at a time on at most [`WALK_THREADS`] threads. A path whose walk did not
/// finish is `None`; `Err` only when `git` cannot start.
fn walk_in_chunks(
    repository: &Repository,
    from: &CommitId,
    wanted: &[WantedPath],
    walk: Walk<'_>,
) -> Result<Vec<Option<Option<DatingCommit>>>, GitReadError> {
    type Walked = Result<Vec<Option<DatingCommit>>, GitReadError>;
    let chunks: Vec<&[WantedPath]> = wanted.chunks(MAX_DATED_PATHS).collect();
    let next = AtomicUsize::new(0);
    let walk_some = || {
        let mut done: Vec<(usize, Walked)> = Vec::new();
        loop {
            let at = next.fetch_add(1, Ordering::Relaxed);
            let Some(chunk) = chunks.get(at) else {
                return done;
            };
            done.push((at, walk(repository, from, chunk)));
        }
    };
    let mut answers: Vec<(usize, Walked)> = std::thread::scope(|scope| {
        let walkers: Vec<_> = (0..WALK_THREADS.min(chunks.len()))
            .map(|_| scope.spawn(walk_some))
            .collect();
        walkers
            .into_iter()
            .flat_map(|walker| {
                walker
                    .join()
                    .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
            })
            .collect()
    });
    answers.sort_unstable_by_key(|(at, _)| *at);
    let mut dates = Vec::with_capacity(wanted.len());
    for ((_, answer), chunk) in answers.into_iter().zip(&chunks) {
        match answer {
            Ok(chunk_dates) => dates.extend(chunk_dates.into_iter().map(Some)),
            Err(GitReadError::Run(GitRunError::Spawn(cause))) => {
                return Err(GitReadError::Run(GitRunError::Spawn(cause)));
            }
            Err(_) => dates.extend(chunk.iter().map(|_| None)),
        }
    }
    Ok(dates)
}
