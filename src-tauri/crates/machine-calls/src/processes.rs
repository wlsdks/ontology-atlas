//! Which processes run now. Whatever keeps a system from telling is an [`Unlisted`], so no caller
//! can take it for a computer on which nothing runs.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::process_key::{ProcessKey, StartTime};

#[cfg(target_os = "linux")]
use crate::linux as system;
#[cfg(target_os = "macos")]
use crate::macos::processes as system;
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
use crate::no_source as system;

/// Why there is no list. Neither says that no process runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unlisted {
    /// Atlas has no way to ask this system, now or later.
    NoSource,
    /// The system was asked and did not answer, or gave a list that cannot be whole: one of this
    /// person's processes without Atlas itself in it. A later ask may be answered.
    Refused,
}

/// The rows of a list the system gave. It has no default, so a missing list cannot become one:
///
/// ```
/// # use machine_calls::processes::{KernelProcesses, Listed, Processes, ProcessRecord, Unlisted};
/// let listed: Result<Listed<ProcessRecord>, Unlisted> = KernelProcesses.own();
/// ```
/// ```compile_fail,E0277
/// # use machine_calls::processes::{KernelProcesses, Listed, Processes, ProcessRecord, Unlisted};
/// let listed: Listed<ProcessRecord> = KernelProcesses.own().unwrap_or_default();
/// ```
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Listed<T>(Vec<T>);

impl<T> Listed<T> {
    pub(crate) const fn new(rows: Vec<T>) -> Self {
        Self(rows)
    }

    pub fn iter(&self) -> std::slice::Iter<'_, T> {
        self.0.iter()
    }
}

impl Listed<ProcessRecord> {
    /// `rows` as a list of the person Atlas runs as. Atlas runs while it asks, so rows without
    /// `atlas` are a refusal.
    pub(crate) fn own(rows: Vec<ProcessRecord>, atlas: u32) -> Result<Self, Unlisted> {
        if rows.iter().any(|row| row.key.pid() == atlas) {
            Ok(Self(rows))
        } else {
            Err(Unlisted::Refused)
        }
    }
}

impl<T> IntoIterator for Listed<T> {
    type Item = T;
    type IntoIter = std::vec::IntoIter<T>;

    fn into_iter(self) -> Self::IntoIter {
        self.0.into_iter()
    }
}

impl<'a, T> IntoIterator for &'a Listed<T> {
    type Item = &'a T;
    type IntoIter = std::slice::Iter<'a, T>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

impl Listed<PathBuf> {
    pub fn any_under(&self, folder: &Path) -> bool {
        self.iter().any(|program| program.starts_with(folder))
    }
}

/// What the kernel's own record says of one process: never an argument, a folder or a path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProcessRecord {
    pub key: ProcessKey,
    pub parent: u32,
    pub uid: u32,
    /// The kernel's short program name, at most 16 bytes.
    pub name: String,
}

/// Where the processes of a computer are read. A process may end between the list and a read of
/// it, which then answers `None`.
pub trait Processes {
    /// Atlas itself.
    fn atlas(&self) -> u32;
    /// The processes of the person Atlas runs as, Atlas itself among them.
    fn own(&self) -> Result<Listed<ProcessRecord>, Unlisted>;
    /// The program file of every process that tells it, other users' included.
    fn programs(&self) -> Result<Listed<PathBuf>, Unlisted>;
    fn executable(&self, pid: u32) -> Option<PathBuf>;
    /// The identifier of every app that runs, by the folder it is packed in.
    fn running_apps(&self) -> HashMap<PathBuf, String>;
    fn working_folder(&self, pid: u32) -> Option<PathBuf>;
    /// The parent of `pid`, when that is a `login` this person started. It runs as root, so
    /// [`own`](Self::own) leaves it out, and a shell's terminal is known only across it.
    fn login_parent(&self, pid: u32) -> Option<u32>;
    /// The processes whose terminal is `terminal`, other users' included: a program keeps its terminal
    /// when the one that started it has ended. Empty where Atlas cannot ask.
    fn on_terminal(&self, terminal: SessionTerminal) -> Vec<u32>;
    /// Whether `pid` started a session of its own (`setsid`). False where nothing is listed.
    fn leads_session(&self, pid: u32) -> bool;
    /// Whether `pid` was forked and has started no program since: it runs its parent's, and handles signals
    /// as that did. False where nothing is listed.
    fn is_copy_of_its_parent(&self, pid: u32) -> bool;
    /// Whether `process` still has its number: it runs, or it ended and its parent has not waited
    /// for it yet, so the parent does not count its time.
    fn is_there(&self, process: ProcessKey) -> bool;
}

/// A terminal, by its number and the process that started the session it belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SessionTerminal {
    pub device: u32,
    pub leader: u32,
}

/// The computer Atlas runs on.
#[derive(Debug, Clone, Copy)]
pub struct KernelProcesses;

impl Processes for KernelProcesses {
    fn atlas(&self) -> u32 {
        std::process::id()
    }

    /// One listing, and one record for each process in it.
    fn own(&self) -> Result<Listed<ProcessRecord>, Unlisted> {
        let own_uid = system::own_uid();
        let records = system::process_ids()?
            .into_iter()
            .filter_map(|pid| system::record_of(pid, own_uid));
        Listed::own(records.collect(), self.atlas())
    }

    fn programs(&self) -> Result<Listed<PathBuf>, Unlisted> {
        let programs = system::process_ids()?
            .into_iter()
            .filter_map(system::executable);
        Ok(Listed::new(programs.collect()))
    }

    fn executable(&self, pid: u32) -> Option<PathBuf> {
        system::executable(pid)
    }

    fn running_apps(&self) -> HashMap<PathBuf, String> {
        crate::running_app::identifiers()
    }

    fn working_folder(&self, pid: u32) -> Option<PathBuf> {
        system::working_folder(pid)
    }

    fn login_parent(&self, pid: u32) -> Option<u32> {
        system::login_parent(pid)
    }

    fn on_terminal(&self, terminal: SessionTerminal) -> Vec<u32> {
        system::on_terminal(terminal)
    }

    fn leads_session(&self, pid: u32) -> bool {
        system::leads_session(pid)
    }

    fn is_copy_of_its_parent(&self, pid: u32) -> bool {
        system::is_copy_of_its_parent(pid)
    }

    fn is_there(&self, process: ProcessKey) -> bool {
        StartTime::of(process.pid()).is_ok_and(|start| start == process.started())
    }
}
