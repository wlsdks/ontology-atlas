//! Work a person starts from a sentence: a new folder and branch beside their project, prepared as
//! the project's own Git set-up prepares it, with Claude Code in a terminal there and the sentence
//! as its first message.
//!
//! A task is held in memory, and one line of it is kept on the disk so that it can be gone on with after
//! a restart (`kept_lines`); the folder and the branch are Git's and stay. The first message is held
//! until its conversation is known to have begun, and never kept. Nothing is ever logged (`.claude/rules/surface-exceptions-workshop.md`, the thirteenth exception).

#![forbid(unsafe_code)]

mod answers;
mod branch_name;
mod checks_seen;
mod chosen_place;
mod destination;
mod git;
mod kept_lines;
mod last_lines;
mod making;
mod place;
mod project;
mod project_commands;
mod project_settings;
mod report;
#[cfg(test)]
mod secrets_tests;
mod tasks;
mod terminals;
mod test_counts;
mod tidied;
mod what_came;

pub use agent_talk::report::{Named, Report, ReportLine, Section, Whole};
pub use answers::{
    AccountCheck, Agent, BaseGone, CutOff, EarlierRun, EndAnswer, FolderTidied, InTheAccount, Left,
    LeftOut, LostLine, OtherConversation, Phase, PickedPlace, Place, Preview, Refusal,
    RulesUnusable, SetUp, SetUpEnd, StartAnswer, StartedTask, StartingPoint, TaskAccount,
    TaskRules, TaskTerminal, TerminalKind, UnopenedAgent, WhyLost,
};
pub use branch_name::kept_words;
pub use checks_seen::{
    CheckKind, CheckOutcome, CheckRun, ChecksSeen, CommandChecks, FilesAfter, HeardOf, KindOfCheck,
    ReadsCommands,
};
pub use destination::Makes;
pub use git::{BaseLine, FindBase};
pub use project_commands::ProjectCommand;
pub use report::{AgentTold, with_report};
pub use tasks::{
    Ask, BranchToStartFrom, CheckedAccount, ChosenPlace, ChosenRules, ChosenStart, CutOffTask,
    DidMeanwhile, EarlierConversation, EndedTask, FolderClaimed, FolderRules, ForThisTask,
    KeptBranch, KeptConversation, KeptFolder, KeptPlace, KeptStart, LinkedWorktree, NamesModels,
    NewTaskChoices, NewTaskSetting, NotSettled, Opens, OwnStatusLine, OwnTerminal, PlaceStands,
    ProjectFolder, RulesListUnread, RulesNotKept, RunningThere, SavedRules, SavedRulesVersion,
    SettingChange, SettingName, SettingNotKept, SettingUndo, Settings, SettingsFile, Standing,
    StartedWork, TakenBack, Talks, TaskBranch, TaskEnd, TaskFolder, TaskFolders, TaskMeanwhile,
    TaskWorktree, TerminalPlace, TicketAsked, UsualRules, WatchesCalls, WhereItRan, WhileClosed,
    WhyRulesNotRead, WorkToWriteDown, WorkedSpan, WorktreeWithoutBranch, WritesTickets, signed_in,
};
pub use terminal_host::{
    Arrived, EnteredBy, HeldFrom, LONGEST_MESSAGE, NoMessage, NotTyped, OwnMessage, Sent, Size,
};
pub use tidied::{HeldChanges, Tidied};
pub use what_came::{
    EndId, HowItEnded, ReportAsked, Settled, Since, StillRuns, WhatCame, WhyStopped,
};
