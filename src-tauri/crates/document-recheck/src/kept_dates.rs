//! Commit dates of paths, kept while the history they were read from stands.
//!
//! Dating is one `git log` per few neighbouring paths, over as many as 3,000 commits, or one for a
//! folder that holds more than 512 of them. It reads committed history only, so a date holds until [`HistoryState`] changes: the MCP server's rule
//! (`crates/vault-validation/src/kept_history.rs`). Dates are kept per path and not per request,
//! because the page asks for new paths alone. A walk starts at the commit its state names and not at
//! `HEAD`, which may move and come back; nothing read while any other part moved is kept.
//!
//! When only the commit changed, what was kept is carried on to the new one by the commits between
//! (`source_scan::carry_dates`), and only the paths they leave open are walked for.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use confined_files::FileStamp;
use hardened_git::{CommitId, GitReadError, GitRunError, HistoryState, RepoPath, Repository};
use source_scan::{
    Carried, DATING_WINDOW_COMMITS, Dating, DatingCommit, HeldBytes, KnownPath, MAX_DATED_PATHS,
    MoveTrail, MovedFile, PathDate, WantedPath, carry_dates, date_crowded_folders,
    date_recently_touched, trace_moves,
};
use vault_validation::EvidencePair;

use crate::evidence::checked_code::KeptChecks;
use crate::evidence::folder_history::FolderHistory;

mod on_disk;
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
/// Cited files the commits between leave open, as one whose conflict a merge resolved, that are asked
/// about one by one. More of them are walked for together.
const MAX_ASKED_ALONE: usize = 24;
/// Repositories kept, the last few asked: a session opens one or two.
const MAX_KEPT_REPOSITORIES: usize = 4;

/// One walk over history for at most [`MAX_DATED_PATHS`] paths, as `source_scan::read_path_dates` does it.
pub(super) type Walk<'a> =
    &'a dyn Fn(&Repository, &CommitId, &[WantedPath]) -> Result<Vec<PathDate>, GitReadError>;

/// `None` is an answer: nothing in the window touched the path.
type KeptDate = Option<Arc<DatingCommit>>;

/// Where a file went, if anywhere, and the names it was looked for by.
struct KeptMove {
    names: Vec<RepoPath>,
    moved: Option<Arc<MovedFile>>,
}

struct KeptRepository {
    root: PathBuf,
    state: HistoryState,
    id: u64,
    /// Something was read since it was last written down.
    is_unwritten: bool,
    documents: HashMap<RepoPath, KeptDate>,
    code: HashMap<RepoPath, KeptDate>,
    /// What each document held before, for the commit that puts earlier bytes back. One whose past is
    /// not known has no entry.
    pasts: HashMap<RepoPath, Vec<HeldBytes>>,
    /// Each commit once, however many paths it dates.
    commits: HashMap<CommitId, Arc<DatingCommit>>,
    /// Whether a file differs only in comments, imports or layout from a commit's, as it was when
    /// it had the stamp.
    verdicts: HashMap<EvidencePair, (FileStamp, bool)>,
    /// By the path a file left, where it went.
    moves: HashMap<RepoPath, KeptMove>,
    checks: KeptChecks,
    bytes: usize,
}

impl KeptRepository {
    fn new(root: &Path, state: HistoryState, id: u64) -> Self {
        Self {
            root: root.to_path_buf(),
            state,
            id,
            is_unwritten: false,
            documents: HashMap::new(),
            code: HashMap::new(),
            pasts: HashMap::new(),
            commits: HashMap::new(),
            verdicts: HashMap::new(),
            moves: HashMap::new(),
            checks: KeptChecks::default(),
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

    fn insert(&mut self, path: &WantedPath, read: PathDate) {
        let shared = read.date.clone().map(|date| {
            Arc::clone(self.commits.entry(date.commit.clone()).or_insert_with(|| {
                self.bytes += bytes_of_commit(&date);
                Arc::new(date)
            }))
        });
        self.bytes += bytes_of_path(&path.resolved) + bytes_of_past(&read.past);
        match path.dating {
            Dating::FirstCommitWithPresentBytes => {
                if read.known_past().is_some() {
                    self.pasts.insert(path.resolved.clone(), read.past);
                }
                &mut self.documents
            }
            Dating::NewestCommit => &mut self.code,
        }
        .insert(path.resolved.clone(), shared);
    }

    fn known(&self) -> impl Iterator<Item = KnownPath<'_>> {
        let documents = self.documents.keys().map(|path| KnownPath {
            path,
            dating: Dating::FirstCommitWithPresentBytes,
            past: self.pasts.get(path).map(Vec::as_slice),
        });
        documents.chain(self.code.keys().map(|path| KnownPath {
            path,
            dating: Dating::NewestCommit,
            past: None,
        }))
    }

    /// What is kept here as it stands at `state`, which differs in its commit alone, under the name
    /// `id`. A path or a move the commits between leave open is left out.
    fn carried_to(
        mut self,
        repository: &Repository,
        state: &HistoryState,
        id: u64,
    ) -> Result<Self, GitReadError> {
        let known: Vec<KnownPath<'_>> = self.known().collect();
        let (gone, trails): (Vec<&RepoPath>, Vec<&[RepoPath]>) = self
            .moves
            .iter()
            .map(|(gone, kept)| (gone, kept.names.as_slice()))
            .unzip();
        let older = self.state.head();
        let carried = carry_dates(repository, older, state.head(), &known, &trails)?;
        let touched: Vec<RepoPath> = gone
            .into_iter()
            .zip(carried.trails)
            .filter(|(_, still_holds)| !still_holds)
            .map(|(gone, _)| gone.clone())
            .collect();
        let mut changed = Vec::new();
        for (path, carried) in known.iter().zip(carried.paths) {
            let now = match carried {
                Carried::AsKnown => continue,
                Carried::Now(read) => Some(read),
                Carried::Unknown => None,
            };
            changed.push((path.path.clone(), path.dating, now));
        }
        let open: Vec<RepoPath> = changed
            .iter()
            .filter(|(_, dating, now)| now.is_none() && *dating == Dating::NewestCommit)
            .map(|(path, ..)| path.clone())
            .collect();
        if !open.is_empty() && open.len() <= MAX_ASKED_ALONE {
            let mut dates = date_recently_touched(repository, state.head(), &open)?.into_iter();
            for (_, dating, now) in &mut changed {
                if now.is_none() && *dating == Dating::NewestCommit {
                    *now = dates.next().map(|date| PathDate {
                        date,
                        past: Vec::new(),
                    });
                }
            }
        }
        for gone in touched {
            self.moves.remove(&gone);
        }
        for (path, dating, now) in changed {
            self.bytes = self.bytes.saturating_sub(bytes_of_path(&path));
            if dating == Dating::FirstCommitWithPresentBytes {
                self.documents.remove(&path);
                let past = self.pasts.remove(&path).unwrap_or_default();
                self.bytes = self.bytes.saturating_sub(bytes_of_past(&past));
            } else {
                self.code.remove(&path);
            }
            if let Some(now) = now {
                let path = WantedPath {
                    key: String::new(),
                    resolved: path,
                    dating,
                };
                self.insert(&path, now);
            }
        }
        let bytes = &mut self.bytes;
        self.commits.retain(|_, date| {
            let dates_a_path = Arc::strong_count(date) > 1;
            if !dates_a_path {
                *bytes = bytes.saturating_sub(bytes_of_commit(date));
            }
            dates_a_path
        });
        self.state = state.clone();
        self.checks = KeptChecks::default();
        self.id = id;
        self.is_unwritten = true;
        Ok(self)
    }
}

fn bytes_of_path(path: &RepoPath) -> usize {
    size_of::<(RepoPath, KeptDate)>() + path.as_str().len()
}

fn bytes_of_past(past: &[HeldBytes]) -> usize {
    let held = past.iter().map(|held| {
        let first = held.first.as_ref();
        size_of::<HeldBytes>()
            + held.blob.len()
            + first.map_or(0, |by| by.commit.as_str().len() + by.committed_at.len())
    });
    held.sum()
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
    /// Held while dates are carried on, so that another ask waits for them instead of walking too.
    carrying: Mutex<()>,
    /// The folders whose written dates were looked for, and what each cites, by repository.
    folders: Mutex<HashMap<PathBuf, HashMap<PathBuf, HashSet<RepoPath>>>>,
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
            carrying: Mutex::default(),
            folders: Mutex::default(),
            last_id: AtomicU64::new(0),
            max_paths,
            max_bytes,
        }
    }

    /// Takes up what an earlier run of the app wrote down for `folder`, once: `read` gives the text of
    /// [`Self::write_down`]. A repository read since is left as it is.
    pub fn recall(&self, folder: &Path, read: impl FnOnce() -> Option<String>) {
        let mut folders = self.folders.lock().unwrap_or_else(PoisonError::into_inner);
        if folders.contains_key(folder) {
            return;
        }
        let cites = folders.entry(folder.to_path_buf()).or_default();
        let Some(text) = read() else {
            return;
        };
        let found = on_disk::read(&text, || self.new_id());
        let mut repositories = self.locked();
        for kept in found {
            cites.insert(kept.root.clone(), kept.code.keys().cloned().collect());
            let is_new = repositories.iter().all(|other| other.root != kept.root);
            if is_new && repositories.len() < MAX_KEPT_REPOSITORIES {
                repositories.push(kept);
            }
        }
    }

    /// Hands `write` what is kept of the notes of `folder` and the code they cite, when any of the
    /// repositories `history` was read from holds more than was last written. Nothing of another folder
    /// of the same repository is in it. `write` answers whether it kept them; if not, the next read
    /// hands them over again.
    pub fn write_down(
        &self,
        folder: &Path,
        history: &FolderHistory,
        write: impl FnOnce(&str) -> bool,
    ) {
        let (text, handed) = {
            let mut folders = self.folders.lock().unwrap_or_else(PoisonError::into_inner);
            let cites = folders.entry(folder.to_path_buf()).or_default();
            // A read of the notes alone names no code, and what the folder cites stays.
            cites.extend(history.cited().filter(|(_, cited)| !cited.is_empty()));
            let mut repositories = self.locked();
            let mut read_from: Vec<&mut KeptRepository> = repositories
                .iter_mut()
                .filter(|kept| history.is_of(&kept.root))
                .collect();
            if !read_from.iter().any(|kept| kept.is_unwritten) {
                return;
            }
            for kept in &mut read_from {
                kept.is_unwritten = false;
            }
            let text = on_disk::written(read_from.iter().map(|kept| on_disk::Share {
                kept,
                notes_below: history.notes_below(&kept.root),
                cites: cites.get(&kept.root),
            }));
            let handed: Vec<PathBuf> = read_from.iter().map(|kept| kept.root.clone()).collect();
            (text, handed)
        };
        if write(&text) {
            return;
        }
        for kept in self.locked().iter_mut() {
            kept.is_unwritten |= handed.contains(&kept.root);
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
        self.carry_on(repository, &state);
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
                None => fresh.next().flatten()?.date.map(Arc::new),
            })
            .collect();
        Ok(Some(DatesUnder {
            history: finished.then_some(id),
            dates,
        }))
    }

    /// Brings what was kept of `repository` at another commit on to `state`. What cannot be brought on
    /// is dropped, and walked for as if it had never been read.
    fn carry_on(&self, repository: &Repository, state: &HistoryState) {
        let _one_at_a_time = self.carrying.lock().unwrap_or_else(PoisonError::into_inner);
        let older = {
            let mut repositories = self.locked();
            let is_older = |kept: &KeptRepository| {
                kept.root == repository.folder() && kept.state.differs_by_head_alone(state)
            };
            let Some(at) = repositories.iter().position(is_older) else {
                return;
            };
            repositories.remove(at)
        };
        match older.carried_to(repository, state, self.new_id()) {
            // Read while a graft or a replacement ref came and went, it may be of another history.
            Ok(_) if repository.history_state().ok().as_ref() != Some(state) => {}
            Ok(carried) => self.locked().push(carried),
            Err(error) => log::info!("dates are read anew: {error}"),
        }
    }

    fn new_id(&self) -> u64 {
        self.last_id.fetch_add(1, Ordering::Relaxed) + 1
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
                    Some((
                        path.clone(),
                        Arc::clone(kept.moves.get(path)?.moved.as_ref()?),
                    ))
                })
                .collect();
            let unread: Vec<RepoPath> = unread.into_iter().cloned().collect();
            (kept.state.head().clone(), known, unread)
        };
        let traced = trace_moves(repository, &head, &unread, DATING_WINDOW_COMMITS)?;
        let traced: HashMap<RepoPath, KeptMove> = traced
            .into_iter()
            .map(|(path, MoveTrail { names, moved })| {
                let moved = moved.map(Arc::new);
                (path, KeptMove { names, moved })
            })
            .collect();
        let found: Vec<_> = traced
            .iter()
            .filter_map(|(path, kept)| Some((path.clone(), Arc::clone(kept.moved.as_ref()?))))
            .collect();
        let mut repositories = self.locked();
        let Some(kept) = repositories.iter_mut().find(|kept| kept.id == history) else {
            return Ok(HashMap::new());
        };
        if kept.moves.len() + unread.len() > MAX_KEPT_MOVES {
            kept.moves.clear();
        }
        kept.moves.extend(traced);
        kept.is_unwritten = true;
        Ok(found.into_iter().chain(known).collect())
    }

    /// Runs `read` over what `history` said of checks so far, and keeps what it adds. A second reader
    /// meanwhile starts from nothing. `None` where these dates are no longer kept.
    pub(super) fn with_checks<T>(
        &self,
        history: u64,
        read: impl FnOnce(&CommitId, &mut KeptChecks) -> T,
    ) -> Option<T> {
        let (head, mut checks) = {
            let mut repositories = self.locked();
            let kept = repositories.iter_mut().find(|kept| kept.id == history)?;
            let checks = std::mem::take(&mut kept.checks);
            (kept.state.head().clone(), checks)
        };
        let answer = read(&head, &mut checks);
        let mut repositories = self.locked();
        if let Some(kept) = repositories.iter_mut().find(|kept| kept.id == history) {
            kept.checks = checks;
        }
        Some(answer)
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

    /// Keeps what was read under `state` and drops what the same repository kept under another
    /// history. The least recently asked repository makes room; a path past the bounds is left out
    /// and dated again when asked.
    fn keep(
        &self,
        root: &Path,
        state: &HistoryState,
        paths: &[WantedPath],
        walked: &[Option<PathDate>],
    ) -> u64 {
        let mut repositories = self.locked();
        let same = repositories
            .iter()
            .position(|kept| kept.root == root && kept.state == *state);
        let mut current = if let Some(at) = same {
            repositories.remove(at)
        } else {
            repositories.retain(|kept| kept.root != root);
            KeptRepository::new(root, state.clone(), self.new_id())
        };
        if repositories.len() >= MAX_KEPT_REPOSITORIES {
            repositories.remove(0);
        }
        for (path, read) in paths.iter().zip(walked) {
            let Some(read) = read else { continue };
            let added = bytes_of_path(&path.resolved)
                + read.date.as_ref().map_or(0, bytes_of_commit)
                + bytes_of_past(&read.past);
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
                current.insert(path, read.clone());
                current.is_unwritten = true;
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
            .map(|read| read?.date.map(Arc::new))
            .collect()
    } else {
        vec![None; wanted.len()]
    };
    Ok(DatesUnder {
        history: None,
        dates,
    })
}

/// Asks a crowded folder as a folder and walks for the rest of `wanted` 512 at a time. A path whose walk did not
/// finish is `None`; `Err` only when `git` cannot start.
fn walk_every(
    repository: &Repository,
    from: &CommitId,
    wanted: &[WantedPath],
    walk: Walk<'_>,
) -> Result<Vec<Option<PathDate>>, GitReadError> {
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
    let mut dates: Vec<Option<PathDate>> = crowded.dates.into_iter().map(Some).collect();
    for (place, date) in crowded.open.into_iter().zip(walked) {
        if let Some(slot) = dates.get_mut(place) {
            *slot = date;
        }
    }
    Ok(dates)
}

/// Walks for `wanted` 512 at a time, one after another: [`source_scan::read_path_dates`] spreads each over
/// threads. A path whose walk did not finish is `None`; `Err` only when `git` cannot start.
fn walk_in_chunks(
    repository: &Repository,
    from: &CommitId,
    wanted: &[WantedPath],
    walk: Walk<'_>,
) -> Result<Vec<Option<PathDate>>, GitReadError> {
    let mut dates = Vec::with_capacity(wanted.len());
    for chunk in wanted.chunks(MAX_DATED_PATHS) {
        match walk(repository, from, chunk) {
            Ok(chunk_dates) => dates.extend(chunk_dates.into_iter().map(Some)),
            Err(GitReadError::Run(GitRunError::Spawn(cause))) => {
                return Err(GitReadError::Run(GitRunError::Spawn(cause)));
            }
            Err(_) => dates.extend(chunk.iter().map(|_| None)),
        }
    }
    Ok(dates)
}
