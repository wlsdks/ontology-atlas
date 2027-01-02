use std::collections::HashSet;
use std::fmt;
use std::path::PathBuf;

use confined_files::sha256_hex;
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
}

impl StepFile {
    /// What stood in it, where it went with the change.
    pub(crate) fn text_gone(&self) -> Option<&String> {
        let gone = self.before.as_ref().filter(|_| self.after.is_none());
        gone?.hash.as_ref()
    }

    pub(crate) fn is_empty_now(&self) -> bool {
        let hash = self.after.as_ref().and_then(|copy| copy.hash.as_ref());
        hash.is_some_and(|hash| *hash == sha256_hex(b""))
    }

    pub(crate) fn became_one_of(&self, texts: &HashSet<String>) -> bool {
        let hash = self.after.as_ref().and_then(|copy| copy.hash.as_ref());
        hash.is_some_and(|hash| texts.contains(hash))
    }
}

/// A file of a step that is not taken back with it, as the step left it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextLeft {
    pub path: String,
    /// The SHA-256 of its bytes.
    pub hash: String,
}

fn text_left(path: &str, copy: Option<&FileCopy>) -> Option<TextLeft> {
    let hash = copy?.hash.clone()?;
    Some(TextLeft {
        path: path.to_owned(),
        hash,
    })
}

/// What changed during a step and is not taken back with it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Untold {
    /// Two agents worked in the folder at once.
    pub of_others_too: Vec<String>,
    /// The person may have written them: the call waited for an answer, or the look came too late.
    pub unsure: Vec<String>,
    /// What those of both lists held then, as far as it was read. No copy is kept for it.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub texts: Vec<TextLeft>,
    /// What stood before in those that another program wrote last. Their copies are kept as long as the
    /// step: where the command had written over what the person had not committed, no other is left.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub texts_before: Vec<TextLeft>,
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
    pub(crate) fn is_unsure_of(&mut self, file: &StepFile) {
        self.unsure.push(file.path.clone());
        self.keeps_text_of(file);
    }

    pub(crate) fn is_of_others_too(&mut self, file: &StepFile) {
        self.of_others_too.push(file.path.clone());
        self.keeps_text_of(file);
    }

    fn keeps_text_of(&mut self, file: &StepFile) {
        self.texts
            .extend(text_left(&file.path, file.after.as_ref()));
    }

    pub(crate) fn keeps_what_stood_before(&mut self, file: &StepFile) {
        let before = text_left(&file.path, file.before.as_ref());
        self.texts_before.extend(before);
    }

    pub(crate) fn is_sure_of(&mut self, path: &str) {
        self.unsure.retain(|one| one != path);
        self.texts.retain(|text| text.path != path);
        self.texts_before.retain(|text| text.path != path);
    }

    pub(crate) fn is_nothing(&self) -> bool {
        *self == Self::default()
    }
}

/// What the version that wrote a step knew of a file that is a whole copy of what somebody else had not committed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WholeCopies {
    /// It took one for the agent's own, as 2.23 did.
    #[default]
    NotToldApart,
    ToldApart,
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
    #[serde(default)]
    pub whole_copies: WholeCopies,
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
        for file in &files {
            self.untold.is_unsure_of(file);
        }
        self
    }

    /// It tells of nothing, as a taking back that wrote no file.
    pub(crate) fn is_nothing(&self) -> bool {
        self.files.is_empty() && self.untold.is_nothing()
    }

    /// By path and hash, also of the files that are not surely of its agent.
    pub(crate) fn texts_left(&self) -> impl Iterator<Item = (&str, &str)> {
        let files = self.files.iter().filter_map(|file| {
            let hash = file.after.as_ref()?.hash.as_deref()?;
            Some((&*file.path, hash))
        });
        let texts = self.untold.texts.iter();
        files.chain(texts.map(|text| (&*text.path, &*text.hash)))
    }

    pub(crate) fn hashes(&self) -> impl Iterator<Item = &str> {
        let copies = self
            .files
            .iter()
            .flat_map(|file| [&file.before, &file.after]);
        let of_files = copies.flatten().filter_map(|copy| copy.hash.as_deref());
        let of_the_left = self.untold.texts_before.iter().map(|text| &*text.hash);
        of_files.chain(of_the_left)
    }
}
