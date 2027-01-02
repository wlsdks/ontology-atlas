use std::path::Path;
use std::sync::Arc;

use agent_talk::program::TalkProgram;
use agent_talk::{TurnLimit, WrittenBy};

use crate::judging::JudgesCalls;
use crate::ruled_run::{RuledRun, RuledStart};
use crate::talk::runner::HeardBefore;
use crate::talk::steps::{Begins, Offers};
use crate::work_folder::WorkFolder;

/// Of which run the hooks report.
pub(crate) struct OfWhat {
    pub(crate) program: &'static dyn TalkProgram,
    /// The id of its terminal.
    pub(crate) terminal: String,
    pub(crate) work: WorkFolder,
    /// The name of Atlas's own server in this run, if it was handed one.
    pub(crate) atlas_server: Option<String>,
    /// The message the agent is started with.
    pub(crate) first_message: Option<String>,
    pub(crate) first_written_by: Option<WrittenBy>,
    /// Of a [`RuledRun`](crate::RuledRun) alone, whose opener is told where it never began.
    pub(crate) begins: Option<Begins>,
    pub(crate) offers: Offers,
    pub(crate) limit_of_talk: TurnLimit,
    /// What its program was called with, where that holds it.
    pub(crate) called_with: Option<TurnLimit>,
    /// Is asked before each call. `None` leaves every call to the program.
    pub(crate) judge: Option<Arc<dyn JudgesCalls>>,
    /// Of a run that an earlier Atlas opened.
    pub(crate) before: HeardBefore,
}

impl OfWhat {
    /// A task's, whose words stand in the call alone.
    pub(crate) fn of_a_task(
        program: &'static dyn TalkProgram,
        terminal: &str,
        folder: &Path,
        first_message: Option<String>,
        judge: Option<Arc<dyn JudgesCalls>>,
    ) -> Self {
        Self {
            program,
            terminal: terminal.to_owned(),
            work: WorkFolder::of(folder),
            atlas_server: None,
            first_message,
            first_written_by: None,
            begins: None,
            offers: Offers::AreLeftOut,
            limit_of_talk: TurnLimit::Follows,
            called_with: None,
            judge,
            before: HeardBefore::Nothing,
        }
    }

    pub(crate) fn ruled(terminal: &str, folder: &Path, run: &RuledRun) -> Self {
        Self {
            program: run.program,
            terminal: terminal.to_owned(),
            work: WorkFolder::of(folder),
            atlas_server: run.atlas_server.clone(),
            first_message: run.message_of_the_call().map(str::to_owned),
            first_written_by: run.written_by,
            begins: Some(match run.start {
                RuledStart::Anew(_) => Begins::Anew,
                RuledStart::GoesOn(_) => Begins::GoesOn,
            }),
            offers: Offers::ArePassedOn,
            limit_of_talk: run.limit_of_talk,
            called_with: run.called_with(),
            judge: run.judge.clone(),
            before: HeardBefore::Nothing,
        }
    }
}
