//! What a look tells: each answer is the whole of what is known so far.

use atlas_contract::{Moment, wire};

/// What a picked folder is.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Look {
    /// One project, a map or a folder of documents: it opens as it is.
    Whole,
    /// Part of the project at `path`.
    Inside {
        path: String,
        name: String,
    },
    /// It holds one project and nothing else that opens, and all of it was seen.
    One {
        path: String,
    },
    Several {
        found: Found,
    },
    /// No project in the folders looked at. `found` says how many those were, and what was not seen.
    /// Until its stage is `Done`, one may have been found that a page is not told of yet.
    Nothing {
        found: Found,
    },
    /// The system does not let Atlas list it.
    Refused,
    /// It is not there, or its disk gave no answer.
    Gone,
}

impl Look {
    pub(crate) fn of(found: Found) -> Self {
        if found.projects.is_empty() {
            Self::Nothing { found }
        } else {
            Self::Several { found }
        }
    }
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    /// In the order they were found.
    pub projects: Vec<Project>,
    pub stage: Stage,
    /// How many folders were looked at.
    pub looked: u32,
    /// How many folders the system did not let Atlas list.
    pub refused: u32,
    /// How many folders gave no answer in time, or an error.
    pub slow: u32,
    /// Some folders stand deeper than the look goes.
    pub is_deeper: bool,
}

impl Found {
    pub(crate) const fn nothing_yet(stage: Stage) -> Self {
        Self {
            projects: Vec::new(),
            stage,
            looked: 0,
            refused: 0,
            slow: 0,
            is_deeper: false,
        }
    }
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stage {
    /// More projects may still be found.
    Names,
    /// Every project is there; some still lack their facts.
    Facts,
    Done {
        ended: Ended,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ended {
    Whole,
    /// The person said that this is enough.
    Stopped,
    /// The folder holds more folders than a look goes through.
    TooMany,
    /// Too many folders gave no answer.
    TooSlow,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Project {
    pub name: String,
    /// No other project of the look has it.
    pub path: String,
    /// The folders between the picked one and this, with `/`; empty right below it.
    pub above: String,
    /// Without Git it is a guess, and no task can start in it.
    pub has_git: bool,
    /// Linked worktrees of it found in the picked folder.
    pub worktrees: u32,
    /// Its files are on this disk, not only in the cloud.
    pub is_here: bool,
    /// Whether a look alone would open it: worked on lately, and no copy.
    pub is_ticked: bool,
    pub facts: Facts,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Facts {
    /// Not read yet, or not to be had: the look ended before, or the project is in the cloud.
    NotRead,
    Read {
        /// The language's own name, which no reader's language changes.
        language: Option<&'static str>,
        worked: Worked,
        has_map: bool,
        /// The path of the project this is a copy of: the one of them worked on last.
        copy_of: Option<String>,
    },
}

impl Facts {
    pub fn worked(&self) -> Worked {
        match self {
            Self::Read { worked, .. } => *worked,
            Self::NotRead => Worked::Unknown,
        }
    }

    pub fn copy_of(&self) -> Option<&str> {
        match self {
            Self::Read { copy_of, .. } => copy_of.as_deref(),
            Self::NotRead => None,
        }
    }
}

/// When work was last done here, by Git's own log on this computer.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Worked {
    At {
        at: Moment,
    },
    /// Cloned here, and no commit was made since. A pull is no work.
    OnlyFetched,
    /// The log is gone, was cleared or cannot be read. It is not known, never "not yours".
    Unknown,
}
