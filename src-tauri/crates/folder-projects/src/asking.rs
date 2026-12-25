//! One question of the disk at a time, each with an end. A disk that hangs cannot be told to let go,
//! so the thread that waits on it is left behind and another one goes on.

use std::collections::HashMap;
use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use confined_files::{EntryKind, ProbeEntry, ProbeFolder, ProbedEnds};

/// No folder holds the look for longer.
const LONGEST_WAIT: Duration = Duration::from_millis(if cfg!(test) { 100 } else { 2000 });
/// How soon a look that is told to stop does.
const STOP_WITHIN: Duration = Duration::from_millis(50);
/// How many folders may give no answer before the look ends: each leaves a thread behind.
pub(crate) const MOST_LEFT_BEHIND: u32 = 8;

/// What stands at a name, asked of the name alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Standing {
    /// A link is a link.
    pub(crate) kind: EntryKind,
    pub(crate) is_in_the_cloud: bool,
}

/// The folder a look goes through, by paths below it with `/`. What is asked of it stays inside it and
/// on this disk: a link anywhere on the way leads nowhere, and what is only in the cloud is not touched,
/// since a question of it downloads it.
pub(crate) trait Disk: Send + Sync {
    fn list_at(&self, folder: &str) -> io::Result<Vec<ProbeEntry>>;
    /// `None` when nothing is there.
    fn standing_at(&self, path: &str) -> io::Result<Option<Standing>>;
    fn ends_at(&self, file: &str, head: u64, tail: u64) -> io::Result<ProbedEnds>;

    fn kind_at(&self, path: &str) -> io::Result<Option<EntryKind>> {
        Ok(self.standing_at(path)?.map(|standing| standing.kind))
    }

    fn is_cloud_at(&self, path: &str) -> bool {
        matches!(self.standing_at(path), Ok(Some(standing)) if standing.is_in_the_cloud)
    }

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

    fn standing_at(&self, path: &str) -> io::Result<Option<Standing>> {
        Ok(self.facts(path)?.map(|facts| Standing {
            kind: facts.kind,
            is_in_the_cloud: facts.is_only_in_the_cloud,
        }))
    }

    fn ends_at(&self, file: &str, head: u64, tail: u64) -> io::Result<ProbedEnds> {
        self.read_ends(file, head, tail)
    }
}

/// The disk for the length of one look at one folder, which asks what stands at a name once. Every
/// question below a folder asks for each folder above it again: 29 for one repository, of 4 names.
pub(crate) struct AskedOnce<'a, D: Disk + ?Sized> {
    disk: &'a D,
    known: Mutex<HashMap<String, Option<Standing>>>,
}

impl<'a, D: Disk + ?Sized> AskedOnce<'a, D> {
    pub(crate) fn of(disk: &'a D) -> Self {
        Self {
            disk,
            known: Mutex::default(),
        }
    }
}

impl<D: Disk + ?Sized> Disk for AskedOnce<'_, D> {
    fn list_at(&self, folder: &str) -> io::Result<Vec<ProbeEntry>> {
        self.disk.list_at(folder)
    }

    fn standing_at(&self, path: &str) -> io::Result<Option<Standing>> {
        let known = || self.known.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(standing) = known().get(path) {
            return Ok(*standing);
        }
        let standing = self.disk.standing_at(path)?;
        known().insert(path.to_string(), standing);
        Ok(standing)
    }

    fn ends_at(&self, file: &str, head: u64, tail: u64) -> io::Result<ProbedEnds> {
        self.disk.ends_at(file, head, tail)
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

#[cfg(test)]
mod tests {
    use super::*;

    /// A repository at every folder, which keeps what it was asked for.
    #[derive(Default)]
    struct Counting {
        asked: Mutex<Vec<String>>,
    }

    impl Disk for Counting {
        fn list_at(&self, _: &str) -> io::Result<Vec<ProbeEntry>> {
            Ok(Vec::new())
        }
        fn standing_at(&self, path: &str) -> io::Result<Option<Standing>> {
            self.asked.lock().expect("the names").push(path.to_string());
            if path.ends_with("broken") {
                return Err(io::ErrorKind::PermissionDenied.into());
            }
            Ok(Some(Standing {
                kind: EntryKind::Directory,
                is_in_the_cloud: false,
            }))
        }
        fn ends_at(&self, _: &str, _: u64, _: u64) -> io::Result<ProbedEnds> {
            Err(io::ErrorKind::NotFound.into())
        }
    }

    #[test]
    fn one_look_asks_the_disk_once_for_each_name_and_the_next_asks_anew() {
        let disk = Counting::default();
        for _ in 0..2 {
            let once = AskedOnce::of(&disk);
            assert!(!once.is_only_in_the_cloud("team/shop"));
            assert!(once.list("team/shop").is_ok());
            assert_eq!(once.kind("team/shop/.git"), Some(EntryKind::Directory));
        }
        let look = ["team", "team/shop", "team/shop/.git"];
        assert_eq!(
            *disk.asked.lock().expect("the names"),
            [look, look].concat()
        );
    }

    #[test]
    fn a_refusal_is_told_each_time() {
        let disk = Counting::default();
        let once = AskedOnce::of(&disk);
        for _ in 0..2 {
            let refused = once.list("broken").expect_err("a refusal");
            assert_eq!(refused.kind(), io::ErrorKind::PermissionDenied);
        }
    }
}
