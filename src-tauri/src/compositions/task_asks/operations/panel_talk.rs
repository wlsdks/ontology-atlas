use std::time::Duration;

use agent_talk::TurnLimit;
use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Text, lists_codes, wire,
};
use uuid::Uuid;

use super::TalkPanel;
use super::panel_talks::TalksOf;
use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;

pub(crate) struct PanelTalk;

#[wire(input)]
pub(crate) struct PanelTalkInput {
    of: TalksOf,
    /// Which panel shows it: one of a job is shown by that job alone.
    panel: TalkPanel,
    /// As `panel_talks` lists it.
    id: Text<LONGEST_ID>,
}

#[wire(output)]
pub(crate) struct PanelTalkOutput {
    /// Under which `task_talk` tells it: the terminal its agent runs in, or a name that no terminal has.
    terminal: String,
    /// What the turn that runs may do at most.
    limit: LimitNow,
}

/// As a panel names it where it sends a message.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LimitNow {
    Follows,
    AsksEachWrite,
    ReadsOnly,
}

impl From<TurnLimit> for LimitNow {
    fn from(limit: TurnLimit) -> Self {
        match limit {
            TurnLimit::Follows => Self::Follows,
            TurnLimit::AsksEachWrite => Self::AsksEachWrite,
            TurnLimit::ReadsOnly => Self::ReadsOnly,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PanelTalkFailure {
    /// No line of it is kept for this folder and panel.
    NotKept,
}

#[lists_codes]
impl FailureCode for PanelTalkFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotKept => "panel-talk-not-kept",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotKept => FailureClass::Changed,
        }
    }
}

impl Operation for PanelTalk {
    const NAME: &'static str = "panel_talk";
    const SUMMARY: &'static str = "Where a conversation of a panel is told, its earlier words read from its program's own file.";
}

impl Fetch for PanelTalk {
    const DEADLINE: Duration = Duration::from_secs(15);
    type Input = PanelTalkInput;
    type Output = PanelTalkOutput;
    type Failure = PanelTalkFailure;
}

impl Fetches<PanelTalk> for Reads {
    fn fetch(
        &self,
        input: PanelTalkInput,
        _: &Budget,
    ) -> Result<PanelTalkOutput, Halt<PanelTalkFailure>> {
        let run = input.of.run();
        let not_kept = Halt::Refused(PanelTalkFailure::NotKept);
        let found = Uuid::parse_str(input.id.as_str()).ok().and_then(|id| {
            let place = self.app.place_of(&input.of.folder, &run).ok()?;
            self.bring_back(place.folder(), run, id, &input.panel.kept())
        });
        found
            .map(|terminal| PanelTalkOutput {
                limit: self.talks.limit(&terminal).into(),
                terminal,
            })
            .ok_or(not_kept)
    }
}
