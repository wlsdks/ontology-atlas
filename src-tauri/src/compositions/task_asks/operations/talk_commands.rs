use std::convert::Infallible;
use std::time::Duration;

use agent_talk::program::OwnCommand;
use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};

use super::panel_talks::TalksOf;
use crate::compositions::task_asks::program_of_talk::ProgramOfTalk;
use crate::compositions::task_asks::reads::Reads;

/// The newest may not have come as far as to tell them.
const LOOKS_IN: usize = 5;

pub(crate) struct TalkCommands;

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct TalkCommand {
    /// Typed after a `/`.
    name: String,
    /// What it is for, in its writer's words. Empty where nothing is said.
    what: String,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct TalkCommandsOutput {
    commands: Vec<TalkCommand>,
}

impl From<OwnCommand> for TalkCommand {
    fn from(OwnCommand { name, what }: OwnCommand) -> Self {
        Self { name, what }
    }
}

impl Operation for TalkCommands {
    const NAME: &'static str = "talk_commands";
    const SUMMARY: &'static str = "The person's own commands of Claude Code, as it wrote them down in the newest conversation of the folder that tells them.";
}

impl Fetch for TalkCommands {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TalksOf;
    type Output = TalkCommandsOutput;
    type Failure = Infallible;
}

impl Fetches<TalkCommands> for Reads {
    fn fetch(&self, of: TalksOf, _: &Budget) -> Result<TalkCommandsOutput, Halt<Infallible>> {
        let run = of.run();
        let Ok(place) = self.app.place_of(&of.folder, &run) else {
            return Ok(TalkCommandsOutput {
                commands: Vec::new(),
            });
        };
        let talks = self.talks_in(place.folder(), &run).talks;
        let of_claude_code = talks
            .iter()
            .filter(|talk| talk.line.program == ProgramOfTalk::ClaudeCode);
        let told = of_claude_code
            .take(LOOKS_IN)
            .map(|talk| self.app.own_commands(&talk.line, place.folder()))
            .find(|commands| !commands.is_empty());
        let commands = told.unwrap_or_default();
        Ok(TalkCommandsOutput {
            commands: commands.into_iter().map(Into::into).collect(),
        })
    }
}
