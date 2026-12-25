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

/// The folder a look goes through, by paths below it with `/`.
pub(crate) trait Disk: Send + Sync {
    fn list(&self, folder: &str) -> io::Result<Vec<ProbeEntry>>;
    /// `None` when nothing is there or it cannot be told; a link is a link.
    fn kind(&self, path: &str) -> Option<EntryKind>;
    fn ends(&self, file: &str, head: u64, tail: u64) -> io::Result<ProbedEnds>;
    fn is_only_in_the_cloud(&self, path: &str) -> bool;
}

impl Disk for ProbeFolder {
    fn list(&self, folder: &str) -> io::Result<Vec<ProbeEntry>> {
        Self::list(self, folder)
    }

    fn kind(&self, path: &str) -> Option<EntryKind> {
        Some(self.facts(path).ok()??.kind)
    }

    fn ends(&self, file: &str, head: u64, tail: u64) -> io::Result<ProbedEnds> {
        self.read_ends(file, head, tail)
    }

    fn is_only_in_the_cloud(&self, path: &str) -> bool {
        Self::is_only_in_the_cloud(self, path)
    }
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
        let answer = self.wait(&told);
        if matches!(answer, Err(NoAnswer::Late)) {
            self.left_behind += 1;
            self.jobs = None;
        }
        answer
    }

    fn wait<T>(&self, told: &Receiver<T>) -> Result<T, NoAnswer> {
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
            if asked.elapsed() >= LONGEST_WAIT {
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
