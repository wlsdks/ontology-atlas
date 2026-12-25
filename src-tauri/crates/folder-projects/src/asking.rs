//! One question of the disk at a time, each with an end. A disk that hangs cannot be told to let go,
//! so the thread that waits on it is left behind and another one goes on.

use std::io;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::time::{Duration, Instant};

use confined_files::{EntryKind, ProbeEntry, ProbeFolder, ProbedEnds};

/// No folder holds the look for longer.
const LONGEST_WAIT: Duration = Duration::from_millis(if cfg!(test) { 100 } else { 2000 });
/// How soon a look that is told to stop does.
const STOP_WITHIN: Duration = Duration::from_millis(50);
/// How many folders may give no answer before the look ends: each leaves a thread behind.
pub(crate) const MOST_LEFT_BEHIND: u32 = 8;

/// The folder a look goes through, by paths below it with `/`. What is asked of it stays inside it and
/// on this disk: a link anywhere on the way leads nowhere, and what is only in the cloud is not touched,
/// since a question of it downloads it.
pub(crate) trait Disk: Send + Sync {
    fn list_at(&self, folder: &str) -> io::Result<Vec<ProbeEntry>>;
    /// `None` when nothing is there; a link is a link.
    fn kind_at(&self, path: &str) -> io::Result<Option<EntryKind>>;
    fn ends_at(&self, file: &str, head: u64, tail: u64) -> io::Result<ProbedEnds>;
    fn is_cloud_at(&self, path: &str) -> bool;

    /// Every folder above `path` is a folder of this disk.
    fn is_reached(&self, path: &str) -> bool {
        folders_above(path).all(|above| {
            matches!(self.kind_at(above), Ok(Some(EntryKind::Directory)))
                && !self.is_cloud_at(above)
        })
    }

    /// `None` also where it cannot be told.
    fn kind(&self, path: &str) -> Option<EntryKind> {
        self.is_reached(path)
            .then(|| self.kind_at(path).ok().flatten())
            .flatten()
    }

    fn is_only_in_the_cloud(&self, path: &str) -> bool {
        self.is_reached(path) && self.is_cloud_at(path)
    }

    /// An error says why where the system refused it, also for a folder it lets list and not enter.
    fn list(&self, folder: &str) -> io::Result<Vec<ProbeEntry>> {
        let is_folder = folder.is_empty()
            || self.is_reached(folder) && self.kind_at(folder)? == Some(EntryKind::Directory);
        if !is_folder || self.is_cloud_at(folder) {
            return Err(io::ErrorKind::NotFound.into());
        }
        self.list_at(folder)
    }

    fn ends(&self, file: &str, head: u64, tail: u64) -> io::Result<ProbedEnds> {
        if self.kind(file) != Some(EntryKind::File) || self.is_cloud_at(file) {
            return Err(io::ErrorKind::NotFound.into());
        }
        self.ends_at(file, head, tail)
    }
}

impl Disk for ProbeFolder {
    fn list_at(&self, folder: &str) -> io::Result<Vec<ProbeEntry>> {
        self.list(folder)
    }

    fn kind_at(&self, path: &str) -> io::Result<Option<EntryKind>> {
        Ok(self.facts(path)?.map(|facts| facts.kind))
    }

    fn ends_at(&self, file: &str, head: u64, tail: u64) -> io::Result<ProbedEnds> {
        self.read_ends(file, head, tail)
    }

    fn is_cloud_at(&self, path: &str) -> bool {
        self.is_only_in_the_cloud(path)
    }
}

/// `a` and `a/b` of `a/b/c`.
pub(crate) fn folders_above(path: &str) -> impl Iterator<Item = &str> {
    path.match_indices('/').filter_map(|(at, _)| path.get(..at))
}

type Job<D> = Box<dyn FnOnce(&D) + Send>;

/// Why a question has no answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NoAnswer {
    /// The disk took longer than it may.
    Late,
    Stopped,
    /// Too many questions before this one were late.
    GivenUp,
}

pub(crate) struct Asker<D: Disk + ?Sized> {
    disk: Arc<D>,
    jobs: Option<Sender<Job<D>>>,
    is_stopped: Arc<AtomicBool>,
    pub(crate) left_behind: u32,
}

impl<D: Disk + ?Sized + 'static> Asker<D> {
    pub(crate) const fn new(disk: Arc<D>, is_stopped: Arc<AtomicBool>) -> Self {
        Self {
            disk,
            jobs: None,
            is_stopped,
            left_behind: 0,
        }
    }

    pub(crate) fn ask<T: Send + 'static>(
        &mut self,
        question: impl FnOnce(&D) -> T + Send + 'static,
    ) -> Result<T, NoAnswer> {
        self.ask_within(None, question)
    }

    /// As [`Self::ask`], with an earlier end where `left` is one.
    pub(crate) fn ask_within<T: Send + 'static>(
        &mut self,
        left: Option<Duration>,
        question: impl FnOnce(&D) -> T + Send + 'static,
    ) -> Result<T, NoAnswer> {
        let longest = left.map_or(LONGEST_WAIT, |left| left.min(LONGEST_WAIT));
        if longest.is_zero() {
            return Err(NoAnswer::GivenUp);
        }
        if self.is_stopped.load(Ordering::Relaxed) {
            return Err(NoAnswer::Stopped);
        }
        if self.left_behind >= MOST_LEFT_BEHIND {
            return Err(NoAnswer::GivenUp);
        }
        let (tell, told) = channel();
        let job: Job<D> = Box::new(move |disk| {
            // Nobody listens any more when this one was left behind.
            let _ = tell.send(question(disk));
        });
        let jobs = self.jobs.get_or_insert_with(|| worker(&self.disk));
        if jobs.send(job).is_err() {
            self.jobs = None;
            return Err(NoAnswer::Late);
        }
        let answer = self.wait(&told, longest);
        if matches!(answer, Err(NoAnswer::Late)) {
            self.left_behind += 1;
            self.jobs = None;
        }
        answer
    }

    fn wait<T>(&self, told: &Receiver<T>, longest: Duration) -> Result<T, NoAnswer> {
        let asked = Instant::now();
        loop {
            match told.recv_timeout(STOP_WITHIN) {
                Ok(answer) => return Ok(answer),
                Err(RecvTimeoutError::Disconnected) => return Err(NoAnswer::Late),
                Err(RecvTimeoutError::Timeout) => {}
            }
            if self.is_stopped.load(Ordering::Relaxed) {
                return Err(NoAnswer::Stopped);
            }
            if asked.elapsed() >= longest {
                return Err(NoAnswer::Late);
            }
        }
    }
}

/// Ends when the asker lets go of it, at the latest once its last answer came.
fn worker<D: Disk + ?Sized + 'static>(disk: &Arc<D>) -> Sender<Job<D>> {
    let (jobs, to_do) = channel::<Job<D>>();
    let disk = Arc::clone(disk);
    std::thread::spawn(move || {
        for job in to_do {
            job(&disk);
        }
    });
    jobs
}
