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
}

/// What changed during a step and is not taken back with it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Untold {
    /// Two agents worked in the folder at once, or the look came too late.
    pub of_others_too: Vec<String>,
    /// How many whose names may hold a secret.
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

    pub(crate) fn hashes(&self) -> impl Iterator<Item = &str> {
        let copies = self
            .files
            .iter()
            .flat_map(|file| [&file.before, &file.after]);
        copies.flatten().filter_map(|copy| copy.hash.as_deref())
    }
}
