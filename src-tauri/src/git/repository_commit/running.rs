//! What was pressed in a repository and has not ended: a commit can be stopped, and whoever waits is
//! told what holds them up.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use atlas_contract::wire;
use confined_files::Place;

/// A change of a repository, as the page names it to whoever waits for it.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Doing {
    /// Its hooks and its signing last as long as they do.
    Commit,
    Pull,
    /// It waits for the remote for two minutes at most.
    Push,
    Fetch,
    /// A file discarded, restored, put back or settled.
    File,
    /// A merge given up.
    Merge,
    /// The remote, the name, or a new repository.
    Settings,
    /// Notes that were checked against the code.
    Recheck,
    /// The worktree of a fix is made.
    Fix,
}

/// What of a repository a change needs for itself. Git keeps a commit and a run with the remote apart
/// by its own locks, so neither waits for the other.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Part {
    /// The files, the index and the checked-out branch.
    Work,
    /// Where the remote is, and what is sent to it or received from it.
    Remote,
    Both,
}

impl Part {
    fn meets(self, other: Self) -> bool {
        self == Self::Both || other == Self::Both || self == other
    }
}

struct UnderWay {
    repository: Place,
    /// The top of its worktree.
    repo_root: PathBuf,
    doing: Doing,
    part: Part,
    has_its_turn: bool,
    /// Set once the person pressed Stop.
    stop: Arc<AtomicBool>,
}

static RUNNING: Mutex<Vec<UnderWay>> = Mutex::new(Vec::new());

fn running() -> MutexGuard<'static, Vec<UnderWay>> {
    RUNNING.lock().unwrap_or_else(PoisonError::into_inner)
}

/// One of them, from its press to its end.
pub(crate) struct Running {
    repo_root: PathBuf,
    stop: Arc<AtomicBool>,
}

impl Running {
    pub(crate) fn start(doing: Doing, part: Part, repo_root: PathBuf) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let repository = Place::of_repository(&repo_root);
        running().push(UnderWay {
            repository,
            repo_root: repo_root.clone(),
            doing,
            part,
            has_its_turn: false,
            stop: Arc::clone(&stop),
        });
        Self { repo_root, stop }
    }

    pub(crate) fn has_its_turn(&self) {
        let mut running = running();
        let own = running
            .iter_mut()
            .find(|it| Arc::ptr_eq(&it.stop, &self.stop));
        if let Some(own) = own {
            own.has_its_turn = true;
        }
    }

    pub(in crate::git) fn repo_root(&self) -> &Path {
        &self.repo_root
    }

    pub(in crate::git) fn is_stopped(&self) -> bool {
        self.stop.load(Ordering::Relaxed)
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        running().retain(|it| !Arc::ptr_eq(&it.stop, &self.stop));
    }
}

/// Asks the commits of that worktree to stop, and says whether there were any.
pub(in crate::git) fn stop(repo_root: &Path) -> bool {
    let running = running();
    let commits = running
        .iter()
        .filter(|it| it.doing == Doing::Commit && it.repo_root == repo_root);
    commits.fold(false, |_, commit| {
        commit.stop.store(true, Ordering::Relaxed);
        true
    })
}

/// What of the repository around `folder` waits for its turn.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Wait {
    pub(crate) waiting: Vec<Waiting>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Waiting {
    pub(crate) doing: Doing,
    /// `null` for a change that is not Git's own page's, such as a fix or a cleanup of worktrees.
    pub(crate) behind: Option<Doing>,
}

impl Wait {
    pub(in crate::git) const NONE: Self = Self {
        waiting: Vec::new(),
    };
}

pub(crate) fn wait_around(folder: &Path) -> Wait {
    let repository = Place::of_repository(folder);
    let running = running();
    let here: Vec<&UnderWay> = running
        .iter()
        .filter(|it| it.repository.is_same(&repository))
        .collect();
    let waits = here.iter().enumerate().filter(|(_, it)| !it.has_its_turn);
    Wait {
        waiting: waits
            .map(|(at, waiter)| {
                let holder = here
                    .iter()
                    .find(|it| it.has_its_turn && it.part.meets(waiter.part));
                let earlier = || here.iter().take(at).find(|it| it.part.meets(waiter.part));
                Waiting {
                    doing: waiter.doing,
                    behind: holder.or_else(earlier).map(|it| it.doing),
                }
            })
            .collect(),
    }
}
