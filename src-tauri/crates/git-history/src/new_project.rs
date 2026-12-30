//! A project that is not on this computer yet: a repository cloned from its address, or an empty one with
//! a first commit, since a worktree needs one to start from.
//!
//! The folder it is made in never comes from the page. It lies beside the project worked on last, or where
//! the person showed in the system's panel. Atlas makes that folder itself, so nothing that stands there is
//! written into, and it deletes the folder only while it is empty.

mod address;
mod making;
mod place;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use atlas_contract::{ByteSize, FailureClass, FailureCode, lists_codes, wire};

pub(crate) use address::{Address, LONGEST_ADDRESS};
pub(crate) use making::{cloned, made};
pub(crate) use place::{FreePlace, LONGEST_NAME, Wanted};

/// Where new projects go, and the one that is being made.
#[derive(Clone, Default)]
pub struct NewProjects(Arc<State>);

#[derive(Default)]
struct State {
    /// Shown in the system's panel; it lasts until Atlas quits.
    picked: Mutex<Option<PathBuf>>,
    standing: Mutex<Standing>,
    is_stopped: AtomicBool,
}

#[derive(Default, Clone)]
struct Standing {
    /// The folder a clone fills now.
    filling: Option<PathBuf>,
    /// What Git said of the last one that failed, without an address.
    said: Option<String>,
    /// The folder the last one that failed left with something in it.
    left: Option<PathBuf>,
}

/// Why no project can be made of what was typed.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CannotMake {
    /// No address Git downloads from.
    NotAnAddress,
    /// No name a folder can have.
    BadName,
    /// Something stands there already.
    Taken,
    /// Its folder is inside another repository.
    InsideRepository,
    /// No folder is known to make it in, so the person has to show one.
    NoPlace,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NewProjectFailure {
    Cannot(CannotMake),
    /// The folder it would be made in is not the one that was shown.
    PlaceChanged,
    /// Nobody told Git a name and an email, which a commit carries.
    NoIdentity,
    NoGit,
    SignInRefused,
    NotReached,
    TooLong,
    Stopped,
    /// Git gave another reason, which `new_project_standing` tells.
    GitRefused,
    NotWritten,
}

#[lists_codes]
impl FailureCode for NewProjectFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Cannot(CannotMake::NotAnAddress) => "new-project-not-an-address",
            Self::Cannot(CannotMake::BadName) => "new-project-bad-name",
            Self::Cannot(CannotMake::Taken) => "new-project-taken",
            Self::Cannot(CannotMake::InsideRepository) => "new-project-inside-repository",
            Self::Cannot(CannotMake::NoPlace) => "new-project-no-place",
            Self::PlaceChanged => "new-project-place-changed",
            Self::NoIdentity => "new-project-no-identity",
            Self::NoGit => "new-project-no-git",
            Self::SignInRefused => "new-project-sign-in-refused",
            Self::NotReached => "new-project-not-reached",
            Self::TooLong => "new-project-too-long",
            Self::Stopped => "new-project-stopped",
            Self::GitRefused => "new-project-git-refused",
            Self::NotWritten => "new-project-not-written",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::PlaceChanged | Self::Stopped => FailureClass::NotNow,
            Self::Cannot(_)
            | Self::NoIdentity
            | Self::NoGit
            | Self::SignInRefused
            | Self::NotReached
            | Self::TooLong
            | Self::GitRefused
            | Self::NotWritten => FailureClass::Outside,
        }
    }
}

impl NewProjects {
    /// Takes the folder the person showed in the system's panel, or answers false where no project can be
    /// made in it.
    pub fn take_place(&self, picked: &Path) -> bool {
        let Some(place) = place::holds_projects(picked) else {
            return false;
        };
        *lock(&self.0.picked) = Some(place);
        true
    }

    /// A press begins: what the last one said is over, and so is a Stop that was meant for it. From here on
    /// a Stop counts, also one that comes before Git runs.
    pub(crate) fn offered(&self) {
        let mut standing = self.standing();
        if standing.filling.is_none() {
            *standing = Standing::default();
            self.0.is_stopped.store(false, Ordering::Relaxed);
        }
    }

    /// Ends the clone that was pressed for, as a press of Stop does.
    pub(crate) fn stop(&self) {
        self.0.is_stopped.store(true, Ordering::Relaxed);
    }

    fn is_stopped(&self) -> bool {
        self.0.is_stopped.load(Ordering::Relaxed)
    }

    fn picked(&self) -> Option<PathBuf> {
        lock(&self.0.picked).clone()
    }

    fn standing(&self) -> MutexGuard<'_, Standing> {
        lock(&self.0.standing)
    }

    fn begins(&self, folder: &Path) {
        *self.standing() = Standing {
            filling: Some(folder.to_path_buf()),
            ..Standing::default()
        };
    }

    fn ends(&self, said: Option<String>, left: Option<PathBuf>) {
        *self.standing() = Standing {
            filling: None,
            said,
            left,
        };
    }

    /// Of a clone that runs, how much came; of one that failed, what Git said and what it left.
    pub(crate) fn told(&self) -> (Option<ByteSize>, Option<String>, Option<PathBuf>) {
        let Standing {
            filling,
            said,
            left,
        } = self.standing().clone();
        (filling.as_deref().map(making::received), said, left)
    }
}

fn lock<T>(held: &Mutex<T>) -> MutexGuard<'_, T> {
    held.lock().unwrap_or_else(PoisonError::into_inner)
}
