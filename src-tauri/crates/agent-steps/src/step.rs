use std::fmt;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::files::FileKind;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct StepId(Uuid);

impl StepId {
    pub(crate) fn new() -> Self {
        Self(Uuid::new_v4())
    }
}

impl fmt::Display for StepId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

/// Whose a step is. None of the person's words are in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfRequest {
    pub task: Uuid,
    /// The command of its program.
    pub agent: String,
    pub request: Uuid,
    /// Milliseconds since 1970.
    pub asked_at: i64,
}

impl OfRequest {
    /// The task and its agent.
    pub(crate) fn whose(&self) -> (Uuid, String) {
        (self.task, self.agent.clone())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum What {
    Work {
        of: OfRequest,
    },
    /// The person took back what these steps had left in these files.
    TakenBack {
        steps: Vec<StepId>,
    },
}

/// A file as it stood, with its copy.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileCopy {
    pub kind: FileKind,
    /// The SHA-256 of its bytes. `None` where it was not copied.
    pub hash: Option<String>,
}

/// `None` is no file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StepFile {
    pub path: String,
    pub before: Option<FileCopy>,
    pub after: Option<FileCopy>,
    /// Who could read and write it before, as Unix numbers it, where that was seen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rights: Option<u32>,
    /// The topmost folder that came with the file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub made_folder: Option<String>,
    /// The call named the file, and the same text stood in it in another worktree already, as somebody else
    /// left it there.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_elsewhere_too: bool,
}

/// What changed during a step and is not taken back with it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Untold {
    /// Two agents worked in the folder at once.
    pub of_others_too: Vec<String>,
    /// The person may have written them: the call waited for an answer, or the look came too late.
    pub unsure: Vec<String>,
    /// They stood in the folder before, where Git did not show them. Nothing of them is copied.
    pub was_there: Vec<String>,
    /// Calls that nobody could look at in time, so what they changed is not known.
    pub not_seen: u64,
    /// How many whose names or text may hold a secret.
    pub secret_names: u64,
    /// How many came with commits that were there before, as with a pull.
    pub from_git: u64,
}

impl Untold {
    pub(crate) fn is_nothing(&self) -> bool {
        *self == Self::default()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub id: StepId,
    pub what: What,
    /// The top of the worktree, and the branch it had then.
    pub folder: PathBuf,
    pub branch: Option<String>,
    /// Milliseconds since 1970.
    pub ended_at: i64,
    pub files: Vec<StepFile>,
    #[serde(default, skip_serializing_if = "Untold::is_nothing")]
    pub untold: Untold,
}

impl Step {
    pub fn of(&self) -> Option<&OfRequest> {
        match &self.what {
            What::Work { of } => Some(of),
            What::TakenBack { .. } => None,
        }
    }

    /// The same, with every file named and none that can be taken back.
    pub(crate) fn without_a_way_back(mut self) -> Self {
        let files = std::mem::take(&mut self.files);
        self.untold
            .unsure
            .extend(files.into_iter().map(|file| file.path));
        self
    }

    /// It tells of nothing, as a taking back that wrote no file.
    pub(crate) fn is_nothing(&self) -> bool {
        self.files.is_empty() && self.untold.is_nothing()
    }

    pub(crate) fn hashes(&self) -> impl Iterator<Item = &str> {
        let copies = self
            .files
            .iter()
            .flat_map(|file| [&file.before, &file.after]);
        copies.flatten().filter_map(|copy| copy.hash.as_deref())
    }
}
