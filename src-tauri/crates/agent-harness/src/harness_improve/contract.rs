//! The types every part of Harness Improve shares: the wire enums and payloads the page reads, the
//! ledger rows a check keeps, and the one door every read under a config home goes through.
//! Analysis, the runtime, memory writes and the page compile against this file alone; a change
//! here is a contract change, not a part's own decision.

use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// The event a change to a repository's state emits: a re-read signal only, never a notification.
pub const CHANGED_EVENT: &str = "harness-improve-changed";
/// Every stored file carries it; a reader refuses another value rather than guess.
pub const SCHEMA: u32 = 1;
/// The rule a row's waiting turns were counted under: 1 counts a command that only waits on its
/// first run. A row or Keep from before it reads 0; its waiting figure does not compare with one
/// counted now.
pub const WAIT_RULE: u32 = 1;
/// How weekly figures are counted: 1 counts a session's overlap as clock time and a command that
/// only waits as waiting; 2 counts a session by any of its files; 3 places a subagent run in the week
/// its session began. Raise it when a kind's count changes, so a starting point kept from an
/// earlier check is counted again and never set against weeks counted another way.
pub const FIGURE_RULE: u32 = 3;
/// At most this many proposals show at once; the rest are `more_count`.
pub const MAX_PROPOSALS: usize = 3;
/// After-sessions a kept change needs before it is judged without waiting for 28 days.
pub const WATCH_SESSIONS: usize = 15;

/// A habit a check can raise. Its order is the tie-break when two net shares are equal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    LongSession,
    BigOutput,
    RepeatCommand,
    WideSubagent,
    LongCall,
    WaitTurns,
    Overlap,
}

impl Kind {
    pub const ALL: [Self; 7] = [
        Self::LongSession,
        Self::BigOutput,
        Self::RepeatCommand,
        Self::WideSubagent,
        Self::LongCall,
        Self::WaitTurns,
        Self::Overlap,
    ];

    /// The `rules.<key>` entry of `harnessImprove.json` the kept note is built from.
    pub fn rule_key(self) -> &'static str {
        match self {
            Self::LongSession => "newSession",
            Self::BigOutput => "readParts",
            Self::RepeatCommand => "reuseOutput",
            Self::WideSubagent => "briefSubagents",
            Self::LongCall => "backgroundCalls",
            Self::WaitTurns => "waitForNotice",
            Self::Overlap => "takeTurns",
        }
    }

    /// The note Keep creates in the memory folder, `atlas-` and the kind in kebab case.
    pub fn note_file(self) -> &'static str {
        match self {
            Self::LongSession => "atlas-long-session.md",
            Self::BigOutput => "atlas-big-output.md",
            Self::RepeatCommand => "atlas-repeat-command.md",
            Self::WideSubagent => "atlas-wide-subagent.md",
            Self::LongCall => "atlas-long-call.md",
            Self::WaitTurns => "atlas-wait-turns.md",
            Self::Overlap => "atlas-overlap.md",
        }
    }

    /// The kind that shares this one's cause, if any: checking again and rerunning a command are
    /// one habit, so only the higher of the two shows and either's note holds both.
    pub fn same_cause(self) -> Option<Self> {
        match self {
            Self::RepeatCommand => Some(Self::WaitTurns),
            Self::WaitTurns => Some(Self::RepeatCommand),
            _ => None,
        }
    }
}

/// Why a file was not read, one to one with `reason.*`. It never carries the OS's text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Reason {
    NotFound,
    Denied,
    NotRegular,
    Unreadable,
}

impl Reason {
    pub fn from_io(error: &io::Error) -> Self {
        match error.kind() {
            io::ErrorKind::NotFound => Self::NotFound,
            io::ErrorKind::PermissionDenied => Self::Denied,
            _ if is_link_refusal(error) => Self::NotRegular,
            _ => Self::Unreadable,
        }
    }
}

#[cfg(unix)]
fn is_link_refusal(error: &io::Error) -> bool {
    error.raw_os_error() == Some(libc::ELOOP)
}

#[cfg(not(unix))]
fn is_link_refusal(_error: &io::Error) -> bool {
    false
}

/// Why Keep or Undo left the files as they were. `managed` and `held` refuse before any write.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WriteError {
    ChangedSince,
    /// Claude Code has kept no memory for this repository yet, so no folder holds a note.
    NoMemoryFolder,
    /// This press found the folder. The person is shown its path before anything is written there.
    MemoryFolderFound,
    WriteFailed,
    UndoChanged,
    NoteEdited,
    Managed,
    Held,
}

/// How often a check may start: the person's choice in Improve's check popover, 6 hours unless
/// changed. A check still waits for something new, an idle Mac and the notice.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CheckInterval {
    H1,
    H3,
    #[default]
    H6,
    H9,
    H12,
    H24,
}

impl CheckInterval {
    #[cfg(test)]
    pub const ALL: [Self; 6] = [Self::H1, Self::H3, Self::H6, Self::H9, Self::H12, Self::H24];

    pub fn hours(self) -> u32 {
        match self {
            Self::H1 => 1,
            Self::H3 => 3,
            Self::H6 => 6,
            Self::H9 => 9,
            Self::H12 => 12,
            Self::H24 => 24,
        }
    }
}

/// How long ledger rows stay after their session file is gone.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Retention {
    D30,
    #[default]
    D120,
    D365,
    Off,
}

impl Retention {
    /// `None` under Off: a row goes with its session file.
    pub fn days(self) -> Option<u32> {
        match self {
            Self::D30 => Some(30),
            Self::D120 => Some(120),
            Self::D365 => Some(365),
            Self::Off => None,
        }
    }
}

/// A kept change's single judgment, one to one with `verdict.*`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    Helped,
    Same,
    Worse,
    NoSpread,
    NotEnough,
}

/// Where the background check stands, one to one with `status.*`; `unsupported` is Windows.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    #[default]
    Never,
    Checked,
    Checking,
    Paused,
    Due,
    Off,
    Nothing,
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DismissMode {
    NotNow,
    Never,
}

/// `done` of `total` files while checking or paused; `checked_at_ms` is the last check's end.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckStatus {
    pub kind: Status,
    pub done: u32,
    pub total: u32,
    pub checked_at_ms: Option<u64>,
    /// Why checks are off when the person did not turn them off, one to one with `status.off*`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub off_reason: Option<OffReason>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OffReason {
    /// `settings.json` was written by a newer Atlas, which this build keeps as it is.
    NewerSettings,
    /// One of the repository's own files was written by a newer Atlas: this build reads, checks and
    /// writes none of them.
    NewerHistory,
    /// A first-check notice rendered and the consent it gives could not be written; the next
    /// notice tries again.
    ConsentNotSaved,
    /// `settings.json` did not parse and was set aside; checks stay off until the person turns
    /// them on, as what they had chosen is not known.
    DamagedSettings,
    /// The system did not hand `settings.json` over: checks stay off and the file stays as it is
    /// until it does.
    UnreadSettings,
}

/// A kind's cost over the last 7 days: tokens or minutes, never both; both `None` reads
/// `proposal.costNone`. `share` is a fraction of the week's context tokens or turn time.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Cost {
    pub tokens: Option<u64>,
    pub minutes: Option<f64>,
    pub share: f64,
}

/// The arguments of `kinds.<kind>.problem`, raw: the page formats sizes, tokens and durations.
/// A kind fills only the fields its sentence names.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProblemArgs {
    pub count: Option<usize>,
    pub total: Option<usize>,
    pub sessions: Option<usize>,
    pub messages: Option<u32>,
    pub calls: Option<u32>,
    pub context_tokens: Option<u64>,
    pub size_chars: Option<u64>,
    /// A tool name already reduced to `[A-Za-z0-9_.:-]{1,128}` or `other`.
    pub tool: Option<String>,
    pub minutes: Option<f64>,
    pub longest_minutes: Option<f64>,
    /// Waiting turns in all, and in the session with the most.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turns: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub largest: Option<usize>,
    /// The most long commands running at one instant in the last 7 days.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub peak: Option<usize>,
    /// What the kind's largest figure is allowed to reach, in that figure's own unit. The page's
    /// answer fills it (`analysis::largest_allowed`); a stored finding carries none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limit: Option<f64>,
}

/// One instance behind a proposal; `agent` names the subagent when the instance is in one.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Evidence {
    pub session8: String,
    pub at_ms: u64,
    pub agent: Option<String>,
    pub figure: f64,
    /// Long commands running at once at the busiest instant of this one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at_once: Option<usize>,
}

/// Present until 3 sessions follow the kind's trigger window: `count` of `total` so far.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Learning {
    pub count: usize,
    pub total: usize,
    pub after_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Proposal {
    pub kind: Kind,
    pub net_share: f64,
    pub cost: Cost,
    pub problem: ProblemArgs,
    pub evidence: Vec<Evidence>,
    pub learning: Option<Learning>,
    /// Where the kind's trigger window ends: the check that first raised it, carried by every later
    /// check while it stays raised. A Keep's starting point leaves out the 7 days before it.
    pub trigger_at_ms: u64,
    /// The note Keep would create, `Kind::note_file`.
    pub file: String,
    /// Bytes the index line adds at every session start.
    pub bytes_added: u64,
}

/// What a share is a fraction of: the week's context tokens or its turn time.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MeasureUnit {
    Tokens,
    Minutes,
}

/// One kind's share of the last 7 days, raised or not: what the board draws for every kind.
/// `share` is the same gross fraction `Cost::share` carries for a raised kind.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Measured {
    pub kind: Kind,
    pub share: f64,
    pub unit: MeasureUnit,
}

/// Collapsed and uncounted: something seen that has nothing to keep.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Notice {
    #[serde(rename_all = "camelCase")]
    SlowHook {
        hook: String,
        average_ms: u64,
        runs: u32,
        share: f64,
    },
    #[serde(rename_all = "camelCase")]
    OverLimit {
        line_limit: u32,
        byte_limit: u64,
        line: u32,
    },
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeekCell {
    pub week_at_ms: u64,
    /// The week's figure per session; `None` with no session that week.
    pub value: Option<f64>,
}

/// Where a Keep of the row's kind fell.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tick {
    pub at_ms: u64,
    pub kind: Kind,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyRow {
    pub kind: Kind,
    /// The first check's backfilled week; `None` with no session in it.
    pub starting_point: Option<f64>,
    pub weeks: Vec<WeekCell>,
    pub ticks: Vec<Tick>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Weekly {
    pub rows: Vec<WeeklyRow>,
    /// Sessions in the starting point's week, a subagent run as its session; `None` before any check.
    #[serde(default)]
    pub starting_sessions: Option<usize>,
    /// Sessions in each week cell's 7 days, in `rows[*].weeks` order.
    #[serde(default)]
    pub week_sessions: Vec<usize>,
    /// This week has fewer sessions than a judgment needs, so its figures are too early to read.
    #[serde(default)]
    pub this_week_early: bool,
    /// The `FIGURE_RULE` its starting points were counted under; 0 in findings from before it.
    #[serde(default)]
    pub figure_rule: u32,
}

/// A kept change's judgment. `low` and `high` are the band, `None` when it could not be drawn
/// (`notEnough`); `sessions` is the after-window count.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Judgment {
    pub kind: Verdict,
    pub low: Option<f64>,
    pub high: Option<f64>,
    pub sessions: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptRow {
    pub keep_id: String,
    pub at_ms: u64,
    pub kind: Kind,
    pub file: String,
    /// The starting point's mean; `None` with no session before the Keep.
    pub before: Option<f64>,
    /// The sessions that mean is of.
    #[serde(default)]
    pub before_sessions: usize,
    pub after: Option<f64>,
    /// After-sessions so far while watching, of `WATCH_SESSIONS`; `None` once judged.
    pub watching: Option<usize>,
    pub verdict: Option<Judgment>,
    /// The person changed the note after Atlas wrote it.
    pub edited: bool,
    /// Bytes the Keep's index line adds at every session start, the exact effect it had.
    #[serde(default)]
    pub bytes_added: u64,
}

/// Bytes Claude Code loads at every session start, from the last check.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStartLoad {
    pub index_bytes: u64,
    pub index_lines: u32,
    pub instruction_bytes: u64,
    /// Only when Codex reads this repository.
    pub codex_bytes: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dismissed {
    pub kind: Kind,
    pub mode: DismissMode,
    pub at_ms: u64,
    /// Not now's bar: the net share the kind must reach to show again; `None` under Never.
    pub bar: Option<f64>,
}

/// What the last check read, for What this read.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadSummary {
    pub sessions: u32,
    pub subagents: u32,
    /// This repository's main sessions the last check left unread because they were written
    /// within `SESSION_IDLE_MS` of it: still going.
    pub waiting_sessions: u32,
    /// The same for subagent runs.
    pub waiting_subagents: u32,
    pub from_at_ms: Option<u64>,
    pub to_at_ms: Option<u64>,
    /// Folders the sessions came from, as the person's own paths with `~` for the home folder.
    pub folders: Vec<String>,
    pub notes: u32,
    pub memory_path: Option<String>,
    pub enabled: bool,
    pub retention: Retention,
    pub interval: CheckInterval,
    pub dismissed: Vec<Dismissed>,
    /// Long commands of present sessions past the newest 200 a session keeps: not compared.
    #[serde(default)]
    pub skipped_long_commands: usize,
}

/// A Claude Code memory folder for this repository; with more than one, proposals wait for a
/// choice.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryFolder {
    pub id: String,
    pub path: String,
    pub notes: u32,
    pub changed_at_ms: Option<u64>,
    pub chosen: bool,
}

/// Why no memory folder is chosen although there is one: nothing is written until the person picks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FolderQuestion {
    Several,
    /// The folder the person chose was not found, and another was.
    ChosenNotFound,
    /// Only one was found, and a place where another may be could not be looked into.
    OthersUnread,
}

/// Everything Improve shows for one repository.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImproveState {
    pub status: CheckStatus,
    pub notice_shown: bool,
    /// Organisation-managed settings: Copy replaces Keep.
    pub managed: bool,
    /// At most `MAX_PROPOSALS`, by net share.
    pub proposals: Vec<Proposal>,
    pub more_count: u32,
    /// The rail count: how many proposals show.
    pub badge_count: u32,
    pub notices: Vec<Notice>,
    pub weekly: Weekly,
    pub kept: Vec<KeptRow>,
    pub loaded_bytes: u64,
    pub load: SessionStartLoad,
    pub read: ReadSummary,
    pub memory_folders: Vec<MemoryFolder>,
    #[serde(default)]
    pub folder_question: Option<FolderQuestion>,
    /// One entry per file not read.
    pub partial: Vec<Reason>,
    /// Every kind's share from the last check, in `Kind::ALL` order; empty before one, or from
    /// findings stored before it was kept.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub measured: Vec<Measured>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImproveSettings {
    pub enabled: bool,
    pub retention: Retention,
    pub interval: CheckInterval,
    pub total_bytes: u64,
    pub repo_count: u32,
    /// Claude Code's own `cleanupPeriodDays`, read-only; `None` when it sets none.
    pub claude_cleanup_days: Option<u32>,
}

/// The payload of `CHANGED_EVENT`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedEvent {
    pub repo_key: String,
}

// ---- Ledger: what a check keeps, app data `harness-improve/<repo key>/` ----

/// One session or subagent file as a check found it, before it is read.
#[derive(Debug, Clone, PartialEq)]
pub struct SessionFile {
    pub path: PathBuf,
    pub size: u64,
    pub changed_at_ms: u64,
    pub subagent: bool,
    /// An agent-teams teammate's own file, read as a run of its lead's session. A teammate works
    /// through several rounds by design, so its calls never judge a subagent brief.
    pub teammate: bool,
}

/// The per-check key Bash commands are hashed under: drawn from the OS per check, never stored.
#[derive(Clone)]
pub struct CommandKey(pub [u8; 32]);

impl std::fmt::Debug for CommandKey {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("CommandKey(..)")
    }
}

/// A kind's figure for one session; `None` when a needed key was missing, which raises nothing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KindFigure {
    pub kind: Kind,
    pub figure: Option<f64>,
    /// Instances over the kind's threshold in this session.
    pub count: usize,
    /// The weekly-cost unit of `Cost`: tokens or minutes.
    pub cost: f64,
}

/// One of a session's five largest instances.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub kind: Kind,
    /// A tool, hook or subagent name reduced to `[A-Za-z0-9_.:-]{1,128}` or `other`.
    pub name: String,
    pub at_ms: u64,
    pub figure: f64,
    /// An overlapped long command's busiest instant: how many ran at once.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at_once: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookTiming {
    pub name: String,
    pub runs: u32,
    pub total_ms: u64,
}

/// A session file's numbers. No message, command, tool or error text, path or full session id.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionRow {
    /// SHA-256 of the install salt, the full session id and the subagent file name, lower hex.
    pub id_hash: String,
    pub session8: String,
    pub subagent: bool,
    pub size: u64,
    pub changed_at_ms: u64,
    pub started_at_ms: u64,
    pub day_at_ms: u64,
    pub turns: usize,
    pub typed_messages: u32,
    pub tool_calls: u32,
    pub context_tokens: u64,
    pub turn_ms: u64,
    /// Turns per 25K-token context bucket, index 0 for under 25K.
    pub context_buckets: Vec<u32>,
    pub figures: Vec<KindFigure>,
    pub largest: Vec<Instance>,
    pub hooks: Vec<HookTiming>,
    pub skipped_lines: u32,
    /// Session file gone; the row stays under the person's retention.
    pub gone: bool,
    /// Start and end, Unix milliseconds, of the file's long commands (`LONG_COMMAND_MS`), the
    /// newest `MAX_LONG_COMMANDS`: numbers only, so a check can compare them with files it did not
    /// read again. `None` when a Bash call lacked a time, which leaves its overlap unknown.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub long_commands: Option<Vec<[u64; 2]>>,
    /// Long commands past `MAX_LONG_COMMANDS`, the oldest, dropped and so never compared.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub long_commands_skipped: usize,
    /// `WAIT_RULE` when read; 0 in a row from before it.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub wait_rule: u32,
    /// An agent-teams teammate's run (`SessionFile::teammate`); false in a row from before it.
    #[serde(default, skip_serializing_if = "is_false")]
    pub teammate: bool,
}

#[expect(
    clippy::trivially_copy_pass_by_ref,
    reason = "serde's `skip_serializing_if` hands over a reference"
)]
fn is_false(flag: &bool) -> bool {
    !*flag
}

fn is_zero<T: Default + PartialEq>(count: &T) -> bool {
    *count == T::default()
}

/// What one check read and loaded.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckRow {
    pub at_ms: u64,
    pub files_read: u32,
    pub load: SessionStartLoad,
}

/// The starting point a Keep freezes: mean, deviation and session count.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartingPoint {
    pub mean: f64,
    pub deviation: f64,
    pub sessions: usize,
}

/// What Keep wrote, enough for Undo to reverse it and to tell an edited note.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeepWrite {
    pub memory_folder: PathBuf,
    pub note_file: String,
    /// SHA-256 of the note's bytes as Atlas wrote them, lower hex.
    pub note_sha256: String,
    /// The line appended to the index, Atlas's own catalogue text.
    pub index_line: String,
    /// The index's earlier version in the versions folder.
    pub index_version: String,
    pub bytes_added: u64,
    /// SHA-256 of the index as Keep left it, lower hex; empty in a ledger from before it was kept.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub index_sha256: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LedgerKeep {
    pub keep_id: String,
    pub at_ms: u64,
    pub kind: Kind,
    pub starting_point: StartingPoint,
    pub write: KeepWrite,
    pub judgment: Option<Judgment>,
    pub undone_at_ms: Option<u64>,
    /// The `WAIT_RULE` its starting point was counted under; 0 in a Keep from before it.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub wait_rule: u32,
}

/// `ledger.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ledger {
    pub schema: u32,
    pub sessions: Vec<SessionRow>,
    pub checks: Vec<CheckRow>,
    pub keeps: Vec<LedgerKeep>,
}

impl Default for Ledger {
    fn default() -> Self {
        Self {
            schema: SCHEMA,
            sessions: Vec::new(),
            checks: Vec::new(),
            keeps: Vec::new(),
        }
    }
}

/// What analysis judges from, assembled by the runtime.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct FindingsInput {
    pub now_ms: u64,
    pub sessions: Vec<SessionRow>,
    pub keeps: Vec<LedgerKeep>,
    pub dismissed: Vec<Dismissed>,
    pub load: SessionStartLoad,
    pub previous: Option<Findings>,
    /// The peak `overlap::apply` returned from the same sweep that set the rows' overlap.
    pub overlap_peak: usize,
}

/// A Keep's first judgment, for the runtime to freeze into its ledger row.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeepJudgment {
    pub keep_id: String,
    pub judgment: Judgment,
}

/// `findings.json`, rebuilt by every check. Every raised kind, ranked; the page shows the first
/// `MAX_PROPOSALS` not dismissed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Findings {
    pub schema: u32,
    pub checked_at_ms: u64,
    pub proposals: Vec<Proposal>,
    pub notices: Vec<Notice>,
    pub weekly: Weekly,
    pub judgments: Vec<KeepJudgment>,
    /// Every kind's share of the last 7 days, in `Kind::ALL` order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub measured: Vec<Measured>,
}

impl Default for Findings {
    fn default() -> Self {
        Self {
            schema: SCHEMA,
            checked_at_ms: 0,
            proposals: Vec::new(),
            notices: Vec::new(),
            weekly: Weekly::default(),
            judgments: Vec::new(),
            measured: Vec::new(),
        }
    }
}

// ---- The one door for reads under a config home ----

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryKind {
    File,
    Dir,
    Link,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConfigEntry {
    pub name: OsString,
    pub kind: EntryKind,
}

/// A path's own metadata: a link is reported as a link, never followed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ConfigMeta {
    pub kind: EntryKind,
    pub size: u64,
    pub modified_at_ms: u64,
}

/// Every read under a config home (`~/.claude`, `~/.codex`) goes through this, so a test can
/// prove no file was opened before the notice rendered or while checks are off.
pub trait ConfigFs: Send + Sync {
    /// A regular file, opened without following a final link.
    fn open_read(&self, path: &Path) -> Result<Box<dyn Read + Send>, Reason>;
    fn read_dir(&self, path: &Path) -> Result<Vec<ConfigEntry>, Reason>;
    fn metadata(&self, path: &Path) -> Result<ConfigMeta, Reason>;
    /// The path with every link resolved; it opens and lists nothing.
    fn canonicalize(&self, path: &Path) -> Result<PathBuf, Reason>;
}

fn entry_kind(file_type: fs::FileType) -> EntryKind {
    if file_type.is_symlink() {
        EntryKind::Link
    } else if file_type.is_file() {
        EntryKind::File
    } else if file_type.is_dir() {
        EntryKind::Dir
    } else {
        EntryKind::Other
    }
}

/// Milliseconds from the Unix epoch to `time`; 0 for a time before it.
pub(crate) fn unix_ms(time: SystemTime) -> u64 {
    confined_files::epoch_milliseconds(time)
        .max(0)
        .cast_unsigned()
}

fn modified_ms(metadata: &fs::Metadata) -> u64 {
    metadata.modified().map_or(0, unix_ms)
}

/// The disk as it is.
#[derive(Debug, Clone, Copy, Default)]
pub struct SystemConfigFs;

impl ConfigFs for SystemConfigFs {
    fn open_read(&self, path: &Path) -> Result<Box<dyn Read + Send>, Reason> {
        let mut options = fs::OpenOptions::new();
        options.read(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        }
        let file = options
            .open(path)
            .map_err(|error| Reason::from_io(&error))?;
        let metadata = file.metadata().map_err(|error| Reason::from_io(&error))?;
        if !metadata.is_file() {
            return Err(Reason::NotRegular);
        }
        Ok(Box::new(file))
    }

    fn read_dir(&self, path: &Path) -> Result<Vec<ConfigEntry>, Reason> {
        let own = fs::symlink_metadata(path).map_err(|error| Reason::from_io(&error))?;
        if !own.is_dir() {
            return Err(Reason::NotRegular);
        }
        let mut entries = Vec::new();
        for entry in fs::read_dir(path).map_err(|error| Reason::from_io(&error))? {
            let entry = entry.map_err(|error| Reason::from_io(&error))?;
            let kind = entry
                .file_type()
                .map(entry_kind)
                .map_err(|error| Reason::from_io(&error))?;
            entries.push(ConfigEntry {
                name: entry.file_name(),
                kind,
            });
        }
        entries.sort_by(|left, right| left.name.cmp(&right.name));
        Ok(entries)
    }

    fn metadata(&self, path: &Path) -> Result<ConfigMeta, Reason> {
        let metadata = fs::symlink_metadata(path).map_err(|error| Reason::from_io(&error))?;
        Ok(ConfigMeta {
            kind: entry_kind(metadata.file_type()),
            size: metadata.len(),
            modified_at_ms: modified_ms(&metadata),
        })
    }

    fn canonicalize(&self, path: &Path) -> Result<PathBuf, Reason> {
        confined_files::verbatim::canonicalize(path).map_err(|error| Reason::from_io(&error))
    }
}

#[cfg(test)]
pub use recording::{FsCall, FsOp, RecordingConfigFs};

#[cfg(test)]
mod recording {
    use super::{ConfigEntry, ConfigFs, ConfigMeta, Reason, SystemConfigFs};
    use std::io::Read;
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum FsOp {
        OpenRead,
        ReadDir,
        Metadata,
        Canonicalize,
    }

    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct FsCall {
        pub op: FsOp,
        pub path: PathBuf,
    }

    /// The disk, with a log of every call: the open-call log the acceptance criteria read.
    #[derive(Debug, Default)]
    pub struct RecordingConfigFs {
        inner: SystemConfigFs,
        calls: Mutex<Vec<FsCall>>,
    }

    impl RecordingConfigFs {
        pub fn new() -> Self {
            Self::default()
        }

        pub fn calls(&self) -> Vec<FsCall> {
            self.calls
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .clone()
        }

        /// Paths `open_read` was asked for, in order.
        pub fn opened(&self) -> Vec<PathBuf> {
            self.calls()
                .into_iter()
                .filter(|call| call.op == FsOp::OpenRead)
                .map(|call| call.path)
                .collect()
        }

        /// Whether any call touched `root` or a path below it.
        #[cfg(target_os = "macos")]
        pub fn touched_below(&self, root: &Path) -> bool {
            self.calls().iter().any(|call| call.path.starts_with(root))
        }

        fn record(&self, op: FsOp, path: &Path) {
            self.calls
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .push(FsCall {
                    op,
                    path: path.to_path_buf(),
                });
        }
    }

    impl ConfigFs for RecordingConfigFs {
        fn open_read(&self, path: &Path) -> Result<Box<dyn Read + Send>, Reason> {
            self.record(FsOp::OpenRead, path);
            self.inner.open_read(path)
        }

        fn read_dir(&self, path: &Path) -> Result<Vec<ConfigEntry>, Reason> {
            self.record(FsOp::ReadDir, path);
            self.inner.read_dir(path)
        }

        fn metadata(&self, path: &Path) -> Result<ConfigMeta, Reason> {
            self.record(FsOp::Metadata, path);
            self.inner.metadata(path)
        }

        fn canonicalize(&self, path: &Path) -> Result<PathBuf, Reason> {
            self.record(FsOp::Canonicalize, path);
            self.inner.canonicalize(path)
        }
    }
}

#[cfg(test)]
mod tests;
