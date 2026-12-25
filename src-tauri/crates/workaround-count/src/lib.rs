//! Workarounds in TypeScript and JavaScript source: code that puts a problem off instead of fixing
//! its cause (`docs/specs/2026-12-19-weeds-lens.md`, Definitions).
//!
//! The crate is pure. The app hands it file text and the concepts' paths; it answers which lines
//! are workarounds ([`classify`]), which concept or folder owns each file ([`attribute`]), the
//! places in rank order ([`rank`]) and whether a fix removed its workaround ([`verdict`]).
//!
//! The types below are what the page reads, field for field
//! (`src/shared/lib/workarounds/tauri-workarounds.ts`); `tests/contract.rs` and the page's test
//! read the same fixture, so a field renamed on one side fails on both.

use std::collections::BTreeMap;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

pub mod attribute;
pub mod classify;
pub mod rank;
pub mod verdict;

/// A counted shape's id: a row of `shapes.json` and the copy key
/// `topology.workarounds.shape.<id>`.
pub type ShapeId = String;

/// `concept:<map concept id>` for a place the map draws, `folder:<repo-relative folder>` for one
/// no concept covers.
pub type PlaceId = String;

/// What reads a shape: the callback of a deferring call, a comment, or a `catch`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ShapeFamily {
    Timer,
    Comment,
    Catch,
}

/// One row of `shapes.json`. A new shape of a family already read is a row and a copy key; a new
/// family is code in [`classify`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShapeRow {
    pub id: ShapeId,
    pub family: ShapeFamily,
    /// What the family's reader needs to tell this shape from its siblings.
    #[serde(default)]
    pub params: serde_json::Map<String, serde_json::Value>,
}

const SHAPES_JSON: &str = include_str!("../shapes.json");

/// The counted shapes, in the order the page lists them. A `shapes.json` that does not parse
/// counts nothing; `tests/contract.rs` fails on it first.
pub fn shapes() -> &'static [ShapeRow] {
    static SHAPES: OnceLock<Vec<ShapeRow>> = OnceLock::new();
    SHAPES.get_or_init(|| serde_json::from_str(SHAPES_JSON).unwrap_or_default())
}

/// One workaround: a line in a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkaroundFinding {
    pub shape: ShapeId,
    /// Repository-relative, `/`-separated.
    pub file: String,
    /// 1-based.
    pub line: u32,
    /// The line, trimmed and cut to 160 characters.
    pub text: String,
    /// The rule a `lintOff` line turns off.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rule: Option<String>,
}

/// How many of one shape a place holds, with the first one as its example.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShapeCount {
    pub shape: ShapeId,
    pub count: u32,
    /// The one rule every `lintOff` line here turns off; absent when they differ or name none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rule: Option<String>,
    pub example: WorkaroundFinding,
    /// The branch a fix of this shape here starts on, `atlas/fix-<shape>-<place-slug>`, before any
    /// `-2` a taken name adds. The app names it with the rule its fix start uses, so the page shows
    /// the name Atlas makes; empty until then.
    pub fix_branch: String,
}

/// How many workarounds one file of a place holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileCount {
    pub file: String,
    pub count: u32,
}

/// A concept on the map, or a folder no concept covers, with the workarounds in its files.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkaroundPlace {
    pub id: PlaceId,
    /// Null for a folder no concept covers.
    pub concept_id: Option<String>,
    /// The repository-relative folder the place's files share.
    pub folder: String,
    pub count: u32,
    /// Null when the history does not reach eight weeks back.
    pub count_eight_weeks_ago: Option<u32>,
    /// 1-5 for the five places with most workarounds, else null.
    pub rank: Option<u8>,
    /// Most first.
    pub shapes: Vec<ShapeCount>,
    /// Most first.
    pub files: Vec<FileCount>,
}

/// One week of the strip: the count at the week's last first-parent commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkaroundWeek {
    /// Monday, `YYYY-MM-DD`, local time.
    pub week_start: String,
    pub commit: String,
    pub total: u32,
    /// Places with a count above zero that week.
    pub by_place: BTreeMap<PlaceId, u32>,
}

/// Whether there was anything to count.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReportStatus {
    Ready,
    NoRepository,
    NoLanguage,
}

/// The count of the checked-out working tree, its places and its weeks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkaroundReport {
    pub status: ReportStatus,
    pub total: u32,
    pub files_counted: u32,
    /// Files left out of the count because they could not be read.
    pub unreadable: u32,
    /// Workarounds in folders no concept covers.
    pub off_map_total: u32,
    /// Every place with a workaround, most first, then by id.
    pub places: Vec<WorkaroundPlace>,
    /// Oldest first, at most 12.
    pub weeks: Vec<WorkaroundWeek>,
    /// The first commit's date, `YYYY-MM-DD`, when the history is shorter than 12 weeks.
    pub history_start: Option<String>,
    /// The checked-out commit; empty when there is no repository.
    pub head: String,
}

/// What a count sends while it runs: the working tree first, then one week at a time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WorkaroundProgress {
    Now {
        report: WorkaroundReport,
    },
    Week {
        /// 1-12, in the order the weeks are counted.
        index: u8,
        week: WorkaroundWeek,
    },
}

/// A fix's worktree and branch, made from the checked-out commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixStarted {
    /// The branch name.
    pub fix_id: String,
    pub branch: String,
    /// Absolute path.
    pub worktree: String,
    pub base_commit: String,
    /// The fixing conversation's first message.
    pub brief: String,
}

/// Where a fix stands, read from Git.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FixState {
    /// This Atlas is writing the worktree's files.
    Starting,
    Open,
    /// The branch is an ancestor of HEAD, or every workaround it removed is gone from the checkout.
    Merged,
    WorktreeGone,
    /// Atlas stopped while it wrote the worktree's files: nobody worked in it.
    StartStopped,
}

/// A fix Atlas started in this repository.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixRecord {
    pub fix_id: String,
    pub branch: String,
    pub worktree: String,
    pub place_id: PlaceId,
    pub shape: ShapeId,
    pub state: FixState,
    /// Null unless judged in this run of the app.
    pub verdict: Option<FixVerdict>,
}

/// The checking conversation's ground: the fix's checks copied into a worktree of the base commit.
/// With no `check_files` there is nothing to run and the fix is judged without a line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckPrepared {
    pub fix_id: String,
    /// Absolute path of the detached worktree at the base commit; empty with no `check_files`.
    pub base_worktree: String,
    /// Absolute path of the fix's worktree.
    pub worktree: String,
    /// Repository-relative test files the fix added or changed, copied into `base_worktree`.
    pub check_files: Vec<String>,
    /// The checking conversation's first message.
    pub brief: String,
    /// Paths the fix changed that configure an agent or a tool, left out of its commit.
    pub left_out: Vec<String>,
}

/// Why a fix's check has no result.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NotRunReason {
    /// The app closed after the fix ran; results live only while it runs.
    Restarted,
    /// The checking conversation ended without a well-formed result line.
    NoReport,
    /// The checking conversation did not start, or the check could not run on the old code.
    FailedToRun,
}

/// Whether a fix counts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FixVerdict {
    /// The workarounds are gone, none was added, and `check` fails on the old code and passes on
    /// the new.
    Fixed {
        before: u32,
        after: u32,
        removed: Vec<WorkaroundFinding>,
        check: String,
    },
    /// The change removes none of the counted workarounds.
    NothingRemoved,
    /// The change adds no check.
    NoCheck,
    /// The added check passes on the old code too.
    CheckPassesOld {
        check: String,
    },
    /// The added check fails on the old code and still fails, or cannot run, on the new.
    CheckFailsNew {
        check: String,
    },
    /// The change adds workarounds; `first` is the first of them.
    NewWorkaround {
        count: u32,
        first: WorkaroundFinding,
    },
    NotRun {
        reason: NotRunReason,
    },
    WorktreeGone,
}
