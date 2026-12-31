//! The code folders of a held folder, kept to place a file an agent names: the repository around it
//! and those connected for its projects, each with its worktrees.
//!
//! Git's records of worktrees are read on a thread of their own, one for each repository, and a
//! question waits for one only [`READ_WAIT`]: a worktree on a disk that does not answer stops the
//! thread that looks at it and no question. They are read when their folder changed, and when a file
//! was left without a concept, at most once in [`READ_AGAIN_AFTER`]: Git makes a worktree's record
//! before it writes in it where the worktree lies, and a moved one changes no folder's time.

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use folder_answers::evidence::{CodeFolders, SourceChoice};

use git_calls::code_sources::CodeSources;
use git_calls::worktree_places::{common_dir, modified, worktree_folders};

const READ_WAIT: Duration = Duration::from_millis(500);
const READ_AGAIN_AFTER: Duration = Duration::from_secs(1);

pub(super) struct HeldCodeFolders {
    ontology: PathBuf,
    choice: SourceChoice,
    held: Arc<Held>,
}

struct Held {
    known: Mutex<Known>,
    read_ended: Condvar,
    read: Box<ReadRecords>,
}

/// Reads the worktrees of the repository at a root; `None` when its records' folder still has the
/// time given.
type ReadRecords = dyn Fn(&Path, Option<Stamp>) -> Option<Records> + Send + Sync;

/// When the folder of a repository's records changed; `None` inside for one without any.
type Stamp = Option<SystemTime>;

struct Known {
    repositories: Vec<Repository>,
    /// A worktree stays after it is removed: what an agent did there keeps its place.
    folders: Arc<CodeFolders>,
    /// Each worktree in `folders` by the repository that has it, as its shared Git folder.
    owners: HashMap<PathBuf, PathBuf>,
}

/// One code folder, by its place in [`CodeSources`].
struct Repository {
    source: usize,
    root: PathBuf,
    /// The records' time when they were last read; `None` before.
    stamp: Option<Stamp>,
    /// When the last read of the records began, whatever their time.
    read_at: Option<Instant>,
    /// When the read that runs now began.
    reading: Option<Instant>,
}

struct Records {
    stamp: Stamp,
    /// The shared Git folder.
    common: PathBuf,
    /// Each worktree, and whether the folder itself says it is this repository's. One that is gone
    /// says nothing, and neither does one another repository made in its place.
    worktrees: Vec<(PathBuf, bool)>,
}

impl HeldCodeFolders {
    /// Without a repository around it, the folder `root` is its own code folder.
    pub(super) fn of(root: &Path) -> Self {
        Self::reading(root, Box::new(read_records))
    }

    fn reading(root: &Path, read: Box<ReadRecords>) -> Self {
        let code = CodeSources::of_any(root);
        let mut folders = CodeFolders::default();
        let mut repositories = Vec::new();
        for (source, folder) in code.sources.iter().enumerate() {
            if folders.source_of(&folder.root).is_none() {
                folders.add(&folder.root, source);
            }
            repositories.push(Repository {
                source,
                root: PathBuf::from(&folder.root),
                stamp: None,
                read_at: None,
                reading: None,
            });
        }
        folders.set_ontology(&root.to_string_lossy());
        Self {
            ontology: root.to_path_buf(),
            choice: code.choice,
            held: Arc::new(Held {
                known: Mutex::new(Known {
                    repositories,
                    folders: Arc::new(folders),
                    owners: HashMap::new(),
                }),
                read_ended: Condvar::new(),
                read,
            }),
        }
    }

    /// The folder of the notes.
    pub(super) fn ontology(&self) -> &Path {
        &self.ontology
    }

    pub(super) fn choice(&self) -> &SourceChoice {
        &self.choice
    }

    /// The code folder of `source`; its worktrees are other folders of it.
    pub(super) fn root_of(&self, source: usize) -> Option<PathBuf> {
        let known = self.held.known();
        let mut repositories = known.repositories.iter();
        let of_it = repositories.find(|repository| repository.source == source)?;
        Some(of_it.root.clone())
    }

    /// What `ask` answers from the folders as they are now, asked once more when that `is_whole` not
    /// and a new read found other folders. Nothing is held while `ask` works.
    pub(super) fn with_current<T>(
        &self,
        ask: impl Fn(&CodeFolders) -> T,
        is_whole: impl Fn(&T) -> bool,
    ) -> T {
        let folders = self.held.after_read(false);
        let answer = ask(&folders);
        if is_whole(&answer) {
            return answer;
        }
        let again = self.held.after_read(true);
        if Arc::ptr_eq(&folders, &again) {
            answer
        } else {
            ask(&again)
        }
    }
}

impl Held {
    fn known(&self) -> MutexGuard<'_, Known> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The folders once every repository was looked at, or as they were for one that takes longer.
    /// With `whatever_their_time`, its records are read though their folder did not change, unless
    /// they just were.
    fn after_read(self: &Arc<Self>, whatever_their_time: bool) -> Arc<CodeFolders> {
        // A read that runs began before this question, and may have missed what it is about.
        let mut known = self.wait_for_reads(self.known());
        let mut started = Vec::new();
        for (at, repository) in known.repositories.iter_mut().enumerate() {
            let is_recent = |read: Instant| read.elapsed() < READ_AGAIN_AFTER;
            let is_due = !whatever_their_time || !repository.read_at.is_some_and(is_recent);
            if repository.reading.is_none() && is_due {
                repository.reading = Some(Instant::now());
                let stamp = repository.stamp.filter(|_| !whatever_their_time);
                started.push((at, repository.root.clone(), stamp));
            }
        }
        for (at, root, stamp) in started {
            let held = Arc::clone(self);
            std::thread::spawn(move || held.read_one(at, &root, stamp));
        }
        Arc::clone(&self.wait_for_reads(known).folders)
    }

    fn wait_for_reads<'a>(&self, mut known: MutexGuard<'a, Known>) -> MutexGuard<'a, Known> {
        loop {
            let began = known.repositories.iter().filter_map(|one| one.reading);
            let Some(left) = began
                .filter_map(|began| READ_WAIT.checked_sub(began.elapsed()))
                .filter(|left| !left.is_zero())
                .max()
            else {
                return known;
            };
            let waited = self.read_ended.wait_timeout(known, left);
            known = waited.unwrap_or_else(PoisonError::into_inner).0;
        }
    }

    fn read_one(&self, at: usize, root: &Path, stamp: Option<Stamp>) {
        let began = Instant::now();
        let read = (self.read)(root, stamp);
        let mut known = self.known();
        if let Some(repository) = known.repositories.get_mut(at) {
            repository.reading = None;
            if let Some(read) = &read {
                repository.stamp = Some(read.stamp);
                repository.read_at = Some(began);
            }
            let source = repository.source;
            if let Some(read) = read {
                known.take(source, read);
            }
        }
        drop(known);
        self.read_ended.notify_all();
    }
}

impl Known {
    /// Puts the worktrees read under `source`. One held for another repository changes hands when the
    /// folder itself says so; a code folder is never another's worktree.
    fn take(&mut self, source: usize, read: Records) {
        for (folder, says_so) in read.worktrees {
            let name = folder.to_string_lossy();
            let is_held = self.folders.source_of(&name).is_some();
            let owner = self.owners.get(&folder);
            let changed_hands = says_so && owner.is_some_and(|owner| *owner != read.common);
            if !is_held || changed_hands {
                Arc::make_mut(&mut self.folders).add(&name, source);
                self.owners.insert(folder, read.common.clone());
            }
        }
    }
}

fn read_records(root: &Path, held: Option<Stamp>) -> Option<Records> {
    let common = shared_git_folder(root);
    // Taken before the records are read, so one made meanwhile is read the next time.
    let stamp = common
        .as_deref()
        .and_then(|common| modified(&common.join("worktrees")));
    if held == Some(stamp) {
        return None;
    }
    let worktrees = worktree_folders(root).into_iter().map(|(folder, _)| {
        let says_so = shared_git_folder(&folder) == common;
        (folder, says_so)
    });
    Some(Records {
        stamp,
        worktrees: worktrees.collect(),
        common: common.unwrap_or_default(),
    })
}

/// Spelled one way, for repositories to be compared by it.
fn shared_git_folder(root: &Path) -> Option<PathBuf> {
    confined_files::verbatim::canonicalize(common_dir(root)?).ok()
}
