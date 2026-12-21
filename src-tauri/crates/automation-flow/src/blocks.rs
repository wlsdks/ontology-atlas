//! The closed set of blocks (`docs/specs/2026-12-05-block-automations.md`, "The blocks"): Start,
//! Read, Branch, For each, AI step, Make, Ask me and Connect, each with its choices for an
//! organization folder and for a codebase folder, and the fields each choice holds.

use serde::Serialize;

use crate::file_names::{FileName, WritableFolder};
use crate::refusal::Field;
use crate::values::{BlockId, FolderPath, OfferedIn, Text};

/// One block of an automation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    pub id: BlockId,
    pub step: Step,
}

/// What a block does.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Step {
    Start { when: StartWhen },
    Read { what: ReadWhat },
    Branch { test: BranchTest },
    ForEach { over: BlockId, cap: u16 },
    AiStep(AiStep),
    Make { what: MakeWhat, content: Text },
    AskMe { question: Text },
    Connect(Connect),
}

/// The kinds of block, by their word in the file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum StepKind {
    Start,
    Read,
    Branch,
    ForEach,
    AiStep,
    Make,
    AskMe,
    Connect,
}

pub(crate) const KINDS: [(&str, StepKind); 8] = [
    ("start", StepKind::Start),
    ("read", StepKind::Read),
    ("branch", StepKind::Branch),
    ("for-each", StepKind::ForEach),
    ("ai-step", StepKind::AiStep),
    ("make", StepKind::Make),
    ("ask-me", StepKind::AskMe),
    ("connect", StepKind::Connect),
];

impl StepKind {
    pub fn word(self) -> &'static str {
        word_of(&KINDS, self)
    }
}

impl Step {
    pub fn kind(&self) -> StepKind {
        match self {
            Self::Start { .. } => StepKind::Start,
            Self::Read { .. } => StepKind::Read,
            Self::Branch { .. } => StepKind::Branch,
            Self::ForEach { .. } => StepKind::ForEach,
            Self::AiStep(_) => StepKind::AiStep,
            Self::Make { .. } => StepKind::Make,
            Self::AskMe { .. } => StepKind::AskMe,
            Self::Connect(_) => StepKind::Connect,
        }
    }

    /// A Make or a Connect send: what ends a path.
    pub fn is_end(&self) -> bool {
        matches!(
            self,
            Self::Make { .. } | Self::Connect(Connect::Send { .. } | Connect::SendToAddress { .. })
        )
    }
}

fn word_of<T: Copy + PartialEq>(table: &[(&'static str, T)], value: T) -> &'static str {
    table
        .iter()
        .find(|(_, held)| *held == value)
        .map_or("", |(word, _)| word)
}

/// What starts an automation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "choice",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum StartWhen {
    AtSetTimes {
        schedule: Schedule,
    },
    SourceArrives,
    PromiseNearsDue {
        days: u8,
    },
    AccountsDiffer,
    MeasureMovesAway,
    CommitLands {
        branch: String,
    },
    ConceptCodeChanged,
    PathChanges {
        path: FolderPath,
    },
    ByHand,
    /// Another automation of the folder, by its file name without `.md`, finished a run.
    AutomationFinished {
        automation: String,
    },
    /// A Connect fetch of another automation of the folder found something new.
    FetchFoundNew {
        automation: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum StartChoice {
    AtSetTimes,
    SourceArrives,
    PromiseNearsDue,
    AccountsDiffer,
    MeasureMovesAway,
    CommitLands,
    ConceptCodeChanged,
    PathChanges,
    ByHand,
    AutomationFinished,
    FetchFoundNew,
}

pub(crate) const START_CHOICES: [(&str, StartChoice, OfferedIn); 11] = [
    ("at-set-times", StartChoice::AtSetTimes, OfferedIn::Both),
    (
        "source-arrives",
        StartChoice::SourceArrives,
        OfferedIn::Organization,
    ),
    (
        "promise-nears-due",
        StartChoice::PromiseNearsDue,
        OfferedIn::Organization,
    ),
    (
        "accounts-differ",
        StartChoice::AccountsDiffer,
        OfferedIn::Organization,
    ),
    (
        "measure-moves-away",
        StartChoice::MeasureMovesAway,
        OfferedIn::Organization,
    ),
    (
        "commit-lands",
        StartChoice::CommitLands,
        OfferedIn::Codebase,
    ),
    (
        "concept-code-changed",
        StartChoice::ConceptCodeChanged,
        OfferedIn::Codebase,
    ),
    (
        "path-changes",
        StartChoice::PathChanges,
        OfferedIn::Codebase,
    ),
    ("by-hand", StartChoice::ByHand, OfferedIn::Both),
    (
        "automation-finished",
        StartChoice::AutomationFinished,
        OfferedIn::Both,
    ),
    (
        "fetch-found-new",
        StartChoice::FetchFoundNew,
        OfferedIn::Both,
    ),
];

impl StartWhen {
    pub(crate) fn choice(&self) -> StartChoice {
        match self {
            Self::AtSetTimes { .. } => StartChoice::AtSetTimes,
            Self::SourceArrives => StartChoice::SourceArrives,
            Self::PromiseNearsDue { .. } => StartChoice::PromiseNearsDue,
            Self::AccountsDiffer => StartChoice::AccountsDiffer,
            Self::MeasureMovesAway => StartChoice::MeasureMovesAway,
            Self::CommitLands { .. } => StartChoice::CommitLands,
            Self::ConceptCodeChanged => StartChoice::ConceptCodeChanged,
            Self::PathChanges { .. } => StartChoice::PathChanges,
            Self::ByHand => StartChoice::ByHand,
            Self::AutomationFinished { .. } => StartChoice::AutomationFinished,
            Self::FetchFoundNew { .. } => StartChoice::FetchFoundNew,
        }
    }
}

/// When a timed start comes round. A run that the closed app missed is a later slice's question.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(
    tag = "every",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Schedule {
    Hour,
    Day { at: TimeOfDay },
    Weekday { at: TimeOfDay },
    Week { on: DayOfWeek, at: TimeOfDay },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DayOfWeek {
    Monday,
    Tuesday,
    Wednesday,
    Thursday,
    Friday,
    Saturday,
    Sunday,
}

pub(crate) const DAYS: [(&str, DayOfWeek); 7] = [
    ("monday", DayOfWeek::Monday),
    ("tuesday", DayOfWeek::Tuesday),
    ("wednesday", DayOfWeek::Wednesday),
    ("thursday", DayOfWeek::Thursday),
    ("friday", DayOfWeek::Friday),
    ("saturday", DayOfWeek::Saturday),
    ("sunday", DayOfWeek::Sunday),
];

impl DayOfWeek {
    pub fn word(self) -> &'static str {
        word_of(&DAYS, self)
    }
}

/// A time of day on this computer's clock, written `HH:MM`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeOfDay {
    pub hour: u8,
    pub minute: u8,
}

impl TimeOfDay {
    pub fn parse(text: &str) -> Option<Self> {
        let (hour, minute) = text.split_once(':')?;
        let two_digits =
            |part: &str| part.len() == 2 && part.bytes().all(|byte| byte.is_ascii_digit());
        if !two_digits(hour) || !two_digits(minute) {
            return None;
        }
        let (hour, minute) = (hour.parse::<u8>().ok()?, minute.parse::<u8>().ok()?);
        (hour < 24 && minute < 60).then_some(Self { hour, minute })
    }

    pub fn written(self) -> String {
        format!("{:02}:{:02}", self.hour, self.minute)
    }
}

/// What a Read block reads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "choice",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ReadWhat {
    NewSources,
    RecordAround,
    Process {
        process: FolderPath,
    },
    GoalMeasures {
        goal: FolderPath,
    },
    ChangedFiles,
    ChangedConcepts,
    ConceptAndNeighbours {
        concept: FolderPath,
    },
    WikiDocuments,
    NamedFile {
        file: FolderPath,
    },
    /// What an earlier Connect fetch brought.
    Fetched {
        from: BlockId,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ReadChoice {
    NewSources,
    RecordAround,
    Process,
    GoalMeasures,
    ChangedFiles,
    ChangedConcepts,
    ConceptAndNeighbours,
    WikiDocuments,
    NamedFile,
    Fetched,
}

pub(crate) const READ_CHOICES: [(&str, ReadChoice, OfferedIn); 10] = [
    (
        "new-sources",
        ReadChoice::NewSources,
        OfferedIn::Organization,
    ),
    (
        "record-around",
        ReadChoice::RecordAround,
        OfferedIn::Organization,
    ),
    ("process", ReadChoice::Process, OfferedIn::Organization),
    (
        "goal-measures",
        ReadChoice::GoalMeasures,
        OfferedIn::Organization,
    ),
    (
        "changed-files",
        ReadChoice::ChangedFiles,
        OfferedIn::Codebase,
    ),
    (
        "changed-concepts",
        ReadChoice::ChangedConcepts,
        OfferedIn::Codebase,
    ),
    (
        "concept-and-neighbours",
        ReadChoice::ConceptAndNeighbours,
        OfferedIn::Codebase,
    ),
    (
        "wiki-documents",
        ReadChoice::WikiDocuments,
        OfferedIn::Codebase,
    ),
    ("named-file", ReadChoice::NamedFile, OfferedIn::Both),
    ("fetched", ReadChoice::Fetched, OfferedIn::Both),
];

impl ReadWhat {
    pub(crate) fn choice(&self) -> ReadChoice {
        match self {
            Self::NewSources => ReadChoice::NewSources,
            Self::RecordAround => ReadChoice::RecordAround,
            Self::Process { .. } => ReadChoice::Process,
            Self::GoalMeasures { .. } => ReadChoice::GoalMeasures,
            Self::ChangedFiles => ReadChoice::ChangedFiles,
            Self::ChangedConcepts => ReadChoice::ChangedConcepts,
            Self::ConceptAndNeighbours { .. } => ReadChoice::ConceptAndNeighbours,
            Self::WikiDocuments => ReadChoice::WikiDocuments,
            Self::NamedFile { .. } => ReadChoice::NamedFile,
            Self::Fetched { .. } => ReadChoice::Fetched,
        }
    }
}

/// The question a Branch answers with no model. `subject` is the earlier result it looks at.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "choice",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BranchTest {
    ListEmpty { subject: BlockId },
    ListLongerThan { subject: BlockId, count: u32 },
    DiffersFromRecord { subject: BlockId },
    PastDue { subject: BlockId },
    TextHolds { subject: BlockId, word: String },
    ConceptStale { subject: BlockId },
    CheckFailed { subject: BlockId },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum BranchChoice {
    ListEmpty,
    ListLongerThan,
    DiffersFromRecord,
    PastDue,
    TextHolds,
    ConceptStale,
    CheckFailed,
}

pub(crate) const BRANCH_CHOICES: [(&str, BranchChoice, OfferedIn); 7] = [
    ("list-empty", BranchChoice::ListEmpty, OfferedIn::Both),
    (
        "list-longer-than",
        BranchChoice::ListLongerThan,
        OfferedIn::Both,
    ),
    (
        "differs-from-record",
        BranchChoice::DiffersFromRecord,
        OfferedIn::Both,
    ),
    ("past-due", BranchChoice::PastDue, OfferedIn::Both),
    ("text-holds", BranchChoice::TextHolds, OfferedIn::Both),
    (
        "concept-stale",
        BranchChoice::ConceptStale,
        OfferedIn::Codebase,
    ),
    (
        "check-failed",
        BranchChoice::CheckFailed,
        OfferedIn::Codebase,
    ),
];

impl BranchTest {
    pub(crate) fn choice(&self) -> BranchChoice {
        match self {
            Self::ListEmpty { .. } => BranchChoice::ListEmpty,
            Self::ListLongerThan { .. } => BranchChoice::ListLongerThan,
            Self::DiffersFromRecord { .. } => BranchChoice::DiffersFromRecord,
            Self::PastDue { .. } => BranchChoice::PastDue,
            Self::TextHolds { .. } => BranchChoice::TextHolds,
            Self::ConceptStale { .. } => BranchChoice::ConceptStale,
            Self::CheckFailed { .. } => BranchChoice::CheckFailed,
        }
    }

    pub fn subject(&self) -> &BlockId {
        match self {
            Self::ListEmpty { subject }
            | Self::ListLongerThan { subject, .. }
            | Self::DiffersFromRecord { subject }
            | Self::PastDue { subject }
            | Self::TextHolds { subject, .. }
            | Self::ConceptStale { subject }
            | Self::CheckFailed { subject } => subject,
        }
    }
}

/// An instruction in the person's own words, run by an agent. The instruction is the file body's
/// section headed with the block's id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStep {
    pub title: String,
    /// The bot that does it, by name; `None` is the person's coding agent.
    pub bot: Option<String>,
    pub result: ResultShape,
    pub instruction: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ResultShape {
    Text,
    List,
}

pub(crate) const RESULT_SHAPES: [(&str, ResultShape); 2] =
    [("text", ResultShape::Text), ("list", ResultShape::List)];

impl ResultShape {
    pub fn word(self) -> &'static str {
        word_of(&RESULT_SHAPES, self)
    }
}

impl Step {
    /// What a later block can pick of this one's result: a list, a text, or nothing (a Start, a
    /// Branch, an Ask me and a send leave no result).
    pub fn result(&self) -> Option<ResultShape> {
        match self {
            Self::Start { .. }
            | Self::Branch { .. }
            | Self::AskMe { .. }
            | Self::Connect(Connect::Send { .. } | Connect::SendToAddress { .. }) => None,
            Self::Connect(Connect::Fetch { .. }) => Some(ResultShape::List),
            Self::Read { what } => Some(match what {
                ReadWhat::Process { .. } | ReadWhat::NamedFile { .. } => ResultShape::Text,
                _ => ResultShape::List,
            }),
            Self::AiStep(step) => Some(step.result),
            // A For each's result is the item it is on; a Make's is what it made.
            Self::ForEach { .. } | Self::Make { .. } => Some(ResultShape::Text),
        }
    }

    /// The shape a field of this block needs of what it picks; `None` when any result will do.
    pub(crate) fn needs(&self, field: Field) -> Option<ResultShape> {
        let needs_list = match (self, field) {
            (Self::ForEach { .. }, Field::Over) => true,
            (Self::Branch { test }, Field::Subject) => matches!(
                test,
                BranchTest::ListEmpty { .. } | BranchTest::ListLongerThan { .. }
            ),
            _ => false,
        };
        needs_list.then_some(ResultShape::List)
    }
}

/// What a Make block leaves in the folder. `content` is what it is made from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "choice",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum MakeWhat {
    DeliverableDraft {
        title: Text,
    },
    RecordProposals,
    TodayLine,
    ReviewProposal,
    AccurateStamp,
    WikiDraft {
        title: Text,
    },
    MarkdownFile {
        folder: WritableFolder,
        name: FileName,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum MakeChoice {
    DeliverableDraft,
    RecordProposals,
    TodayLine,
    ReviewProposal,
    AccurateStamp,
    WikiDraft,
    MarkdownFile,
}

pub(crate) const MAKE_CHOICES: [(&str, MakeChoice, OfferedIn); 7] = [
    (
        "deliverable-draft",
        MakeChoice::DeliverableDraft,
        OfferedIn::Organization,
    ),
    (
        "record-proposals",
        MakeChoice::RecordProposals,
        OfferedIn::Organization,
    ),
    ("today-line", MakeChoice::TodayLine, OfferedIn::Organization),
    (
        "review-proposal",
        MakeChoice::ReviewProposal,
        OfferedIn::Codebase,
    ),
    (
        "accurate-stamp",
        MakeChoice::AccurateStamp,
        OfferedIn::Codebase,
    ),
    ("wiki-draft", MakeChoice::WikiDraft, OfferedIn::Codebase),
    ("markdown-file", MakeChoice::MarkdownFile, OfferedIn::Both),
];

impl MakeWhat {
    pub(crate) fn choice(&self) -> MakeChoice {
        match self {
            Self::DeliverableDraft { .. } => MakeChoice::DeliverableDraft,
            Self::RecordProposals => MakeChoice::RecordProposals,
            Self::TodayLine => MakeChoice::TodayLine,
            Self::ReviewProposal => MakeChoice::ReviewProposal,
            Self::AccurateStamp => MakeChoice::AccurateStamp,
            Self::WikiDraft { .. } => MakeChoice::WikiDraft,
            Self::MarkdownFile { .. } => MakeChoice::MarkdownFile,
        }
    }
}

/// A call to a service the person connected, or to an incoming address they pasted. Every service,
/// channel and connection is a name typed by the person (Connections, rule 1): none can hold a pick
/// or an address. An incoming address is itself the credential for many chat services, so the file
/// names it and this computer keeps it (rule 6): the file travels through Git.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Connect {
    Fetch {
        service: String,
        from: String,
    },
    Send {
        service: String,
        to: String,
        text: Text,
        tries: u8,
    },
    SendToAddress {
        /// The name of the pasted address on this computer.
        connection: String,
        text: Text,
        tries: u8,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ConnectChoice {
    Fetch,
    Send,
    SendToAddress,
}

pub(crate) const CONNECT_CHOICES: [(&str, ConnectChoice, OfferedIn); 3] = [
    ("fetch", ConnectChoice::Fetch, OfferedIn::Both),
    ("send", ConnectChoice::Send, OfferedIn::Both),
    (
        "send-to-address",
        ConnectChoice::SendToAddress,
        OfferedIn::Both,
    ),
];

impl Connect {
    pub(crate) fn choice(&self) -> ConnectChoice {
        match self {
            Self::Fetch { .. } => ConnectChoice::Fetch,
            Self::Send { .. } => ConnectChoice::Send,
            Self::SendToAddress { .. } => ConnectChoice::SendToAddress,
        }
    }
}

/// The word of a choice in its table.
pub(crate) fn choice_word<T: Copy + PartialEq>(
    table: &[(&'static str, T, OfferedIn)],
    value: T,
) -> &'static str {
    table
        .iter()
        .find(|(_, held, _)| *held == value)
        .map_or("", |(word, _, _)| word)
}

/// The most retries a Connect may state.
pub const MOST_TRIES: u8 = 5;
/// The most items a For each may run.
pub const MOST_ITEMS: u16 = 100;
/// The most days ahead a promise start may look.
pub const MOST_DAYS_AHEAD: u8 = 30;
