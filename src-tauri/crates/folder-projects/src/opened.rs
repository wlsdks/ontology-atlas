//! The projects that are open together, as the page draws them, and why some could not be opened.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use atlas_contract::{FailureClass, FailureCode, lists_codes, wire};

use crate::kept::{Followed, KeptFolder, Sighting};
use crate::look::name_of;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenedSeen {
    /// As [`crate::Seen`]'s.
    pub number: u32,
    /// `null` where nothing newer is known, or no folder of several projects is open.
    pub opened: Option<Opened>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opened {
    /// The folder the person picked.
    pub folder: String,
    pub projects: Vec<OpenProject>,
    /// Those of `projects` that Atlas found at another place than they were left at.
    pub moved: Vec<OpenProject>,
    /// Those that were not there at the last choice, until the person opens one or turns it down.
    pub new: Vec<OpenProject>,
    /// Whether moved and new ones are still looked for.
    pub is_looking: bool,
    /// The choice is on the disk, so the folder opens like this next time.
    pub is_kept: bool,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenProject {
    pub name: String,
    /// No other project of the folder has it.
    pub path: String,
    /// The folders between the picked one and this, with `/`; the whole place of its folder where it
    /// lies outside.
    pub above: String,
    /// Not at its place: deleted, moved where it was not found, or its disk is not there.
    pub is_gone: bool,
}

/// Why a press changed nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotOpened {
    /// No choice is kept for this folder.
    NotChosenBefore,
    /// Not a project of the folder, as Atlas knows it.
    NotListed,
    /// None of the chosen ones is at its place, or may be opened.
    AllGone,
    /// Another project that is open stands there.
    ListedAlready,
    /// The place is the picked folder, or one above it.
    HoldsTheFolder,
}

#[lists_codes]
impl FailureCode for NotOpened {
    fn code(&self) -> &'static str {
        match self {
            Self::NotChosenBefore => "projects-not-chosen-before",
            Self::NotListed => "projects-not-listed",
            Self::AllGone => "projects-all-gone",
            Self::ListedAlready => "projects-listed-already",
            Self::HoldsTheFolder => "projects-holds-the-folder",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotChosenBefore
            | Self::NotListed
            | Self::ListedAlready
            | Self::HoldsTheFolder => FailureClass::Invalid,
            Self::AllGone => FailureClass::Changed,
        }
    }
}

/// The open choice as the desk holds it.
#[derive(Debug, Clone)]
pub(crate) struct OpenState {
    pub(crate) kept: KeptFolder,
    pub(crate) gone: HashSet<PathBuf>,
    pub(crate) followed: Followed,
    pub(crate) is_kept: bool,
}

impl OpenState {
    /// The open projects that stand at their places.
    pub(crate) fn there(&self) -> impl Iterator<Item = PathBuf> {
        let there = self.kept.open().filter(|path| !self.gone.contains(*path));
        there.map(Path::to_path_buf)
    }

    /// Only an open project that is gone can be shown a new place.
    pub(crate) fn is_lost(&self, path: &Path) -> Result<(), NotOpened> {
        let is_lost = self.kept.is_open(path) && self.gone.contains(path);
        is_lost.then_some(()).ok_or(NotOpened::NotListed)
    }

    /// The project at `path` where it is a new one, which is then told as new no more.
    pub(crate) fn take_new(&mut self, path: &Path) -> Option<Sighting> {
        let new = &mut self.followed.new;
        let at = new.iter().position(|one| one.path == path)?;
        Some(new.remove(at))
    }

    pub(crate) fn told(&self, is_looking: bool) -> Opened {
        let top = &self.kept.folder;
        let project = |path: &Path| OpenProject {
            name: name_of(path),
            path: path.to_string_lossy().into_owned(),
            above: above(top, path),
            is_gone: self.gone.contains(path),
        };
        Opened {
            folder: top.to_string_lossy().into_owned(),
            projects: self.kept.open().map(project).collect(),
            moved: (self.followed.moved.iter())
                .filter(|path| self.kept.is_open(path))
                .map(|path| project(path))
                .collect(),
            new: (self.followed.new.iter())
                .map(|one| project(&one.path))
                .collect(),
            is_looking,
            is_kept: self.is_kept,
        }
    }
}

/// See [`OpenProject::above`].
pub(crate) fn above(top: &Path, project: &Path) -> String {
    let folder = project.parent().unwrap_or(project);
    match folder.strip_prefix(top) {
        Ok(between) => {
            let parts: Vec<_> = (between.components())
                .map(|part| part.as_os_str().to_string_lossy())
                .collect();
            parts.join("/")
        }
        Err(_) => folder.to_string_lossy().into_owned(),
    }
}
