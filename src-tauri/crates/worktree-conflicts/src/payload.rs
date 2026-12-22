//! The answer, field for field what `src/shared/lib/harness-conflicts/tauri-harness-conflicts.ts`
//! types. The page owns every sentence, so nothing here is prose.

use serde::Serialize;

/// One branch of a pair.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictSide {
    /// The branch, or the worktree's folder and short commit when it is detached.
    pub branch: String,
    /// `None` for the base branch, which no session works on here.
    pub path: Option<String>,
    /// Short hash of the compared commit.
    pub head: String,
    pub committed_at_ms: i64,
    pub agent: Option<String>,
    pub in_progress: bool,
    /// Of this pair's shared files, how many hold changes not committed on this side.
    pub uncommitted_files: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictCommit {
    pub hash: String,
    pub subject: String,
}

/// One place both sides changed, with the count of the lines past the limit of each text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictHunk {
    pub line_a: usize,
    pub line_b: usize,
    pub a: Vec<String>,
    pub b: Vec<String>,
    pub before: Vec<String>,
    pub more_a: usize,
    pub more_b: usize,
    pub more_before: usize,
}

/// A place past the read's limit, by line number on each side.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictPlace {
    pub line_a: usize,
    pub line_b: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ConflictFileKind {
    Text,
    DeletedByA,
    DeletedByB,
    /// No line by line comparison: binary bytes, a link, a submodule or a file mode.
    Binary,
    /// The sides disagree on the file's name or place, so only one of them has it here: a renamed
    /// file, a moved folder, or a folder of the same name.
    OtherName,
    /// A Git config, the repository's or the person's own, names a program for merging this file. It
    /// was not started.
    OwnProgram,
    /// A text is past the size one read takes in.
    TooLarge,
    /// A name the file has or had looks like it holds secrets, so no text was read.
    Hidden,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFile {
    pub path: String,
    pub kind: ConflictFileKind,
    pub hunks: Vec<ConflictHunk>,
    pub more_places: Vec<ConflictPlace>,
    /// Newest first, the ones that changed this file and the other side lacks.
    pub commits_a: Vec<ConflictCommit>,
    pub commits_b: Vec<ConflictCommit>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictPair {
    /// Stable while both branches keep their names.
    pub id: String,
    pub a: ConflictSide,
    /// The base branch is always this side.
    pub b: ConflictSide,
    pub b_is_base: bool,
    /// Branches with no agent at work and no commit for seven days.
    pub quiet: Vec<String>,
    pub files: Vec<ConflictFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanPair {
    pub id: String,
    pub a: String,
    pub b: String,
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UntriedReason {
    /// The shared change is not committed yet, on the row's `branch`.
    Uncommitted,
    Limit,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UntriedPair {
    pub id: String,
    pub a: String,
    pub b: String,
    pub files: Vec<String>,
    pub reason: UntriedReason,
    pub branch: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Conflicts {
    OneWorktree,
    OldGit {
        version: String,
    },
    NoBase {
        repository: String,
    },
    Failed {
        repository: String,
    },
    Read {
        read_at_ms: i64,
        base: String,
        /// Branches compared, the base branch aside.
        branches: usize,
        /// The names, the base branch's included, of those with a pair this read holds a result for.
        compared: Vec<String>,
        pairs: Vec<ConflictPair>,
        clean: Vec<CleanPair>,
        untried: Vec<UntriedPair>,
    },
}
