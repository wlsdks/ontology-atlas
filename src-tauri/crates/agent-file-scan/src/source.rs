//! What a scan asks of a repository, and how a question goes unanswered.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryKind {
    File,
    Directory,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderEntry {
    pub name: String,
    pub kind: EntryKind,
}

/// A file's kept part, and its whole size on disk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceText {
    pub text: String,
    pub bytes: u64,
}

/// The connected repository, or a tree in memory. Paths are relative and `/`-separated; `""` is
/// the root.
pub trait AgentFileSource {
    /// The folder's entries by name, secret names and links left out.
    fn list(&self, path: &str) -> Result<Vec<FolderEntry>, Refusal>;
    fn read(&self, path: &str) -> Result<SourceText, Refusal>;
    /// Whether a path inside the repository names something; a secret name never does.
    fn exists(&self, path: &str) -> bool;
}

/// Why one path went unread while the rest of the scan still counts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum SkipReason {
    NotAllowed,
    Secret,
    TooLarge,
    NotText,
    Changed,
    Unreadable,
}

/// A question the source did not answer: a code, alone or before `: ` and the detail.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refusal(pub String);

impl Refusal {
    pub fn code(&self) -> &str {
        self.0.split_once(':').map_or(&self.0, |(code, _)| code)
    }

    /// The same refusal, naming the path it was met at (`.` for the root) before its own text.
    pub(crate) fn at(self, path: &str) -> Self {
        let place = if path.is_empty() { "." } else { path };
        Self(format!("{}: {place}: {}", self.code(), self.0))
    }

    /// Nothing stands at the path, or not the kind of thing asked for.
    pub(crate) fn is_absence(&self) -> bool {
        matches!(
            self.code(),
            "harness-path-missing" | "harness-not-a-directory" | "harness-not-a-file"
        )
    }

    /// The reason to read past this one path; `None` when the code means nothing can be read.
    pub(crate) fn skip_reason(&self) -> Option<SkipReason> {
        Some(match self.code() {
            "harness-path-not-allowed" | "harness-path-invalid" => SkipReason::NotAllowed,
            "harness-path-denied" => SkipReason::Secret,
            "harness-file-too-large" | "harness-listing-too-large" => SkipReason::TooLarge,
            "harness-not-text" => SkipReason::NotText,
            "harness-path-changed" => SkipReason::Changed,
            "harness-read-failed" => SkipReason::Unreadable,
            _ => return None,
        })
    }
}
