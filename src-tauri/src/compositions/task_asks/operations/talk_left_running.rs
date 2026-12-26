use std::convert::Infallible;
use std::time::Duration;

use agent_talk::RunsOn;
use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Text, wire};
use turn_engine::Talk;

use crate::compositions::task_asks::reads::Reads;
use crate::compositions::task_asks::talks::{OfTalk, Whose};

/// A listing of the processes takes a few milliseconds; the end of an agent may wait for it.
pub(crate) const LOOKS_FOR: Duration = Duration::from_secs(1);
const LONGEST_TERMINAL: usize = 64;

/// Asked before a page ends the agent of a panel, which ends what the agent started.
pub(crate) struct TalkLeftRunning;

#[wire(input)]
pub(crate) struct TalkLeftRunningInput {
    terminal: Text<LONGEST_TERMINAL>,
}

/// What the agent started that goes on after its turn, and ends with its terminal.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum LeftRunning {
    /// Each by the name of its program or script, such as `vite`. Never empty.
    Commands {
        names: Vec<String>,
    },
    Nothing {},
    /// The programs cannot be listed now, or the agent said that something goes on and no command does.
    NotKnown {},
}

impl Operation for TalkLeftRunning {
    const NAME: &'static str = "talk_left_running";
    const SUMMARY: &'static str = "Which commands the agent of a panel started that still run and would end with its terminal.";
}

impl Fetch for TalkLeftRunning {
    const DEADLINE: Duration = Duration::from_secs(2);
    type Input = TalkLeftRunningInput;
    type Output = LeftRunning;
    type Failure = Infallible;
}

impl Fetches<TalkLeftRunning> for Reads {
    fn fetch(
        &self,
        input: TalkLeftRunningInput,
        _: &Budget,
    ) -> Result<LeftRunning, Halt<Infallible>> {
        Ok(self.left_running(input.terminal.as_str()))
    }
}

impl Reads {
    pub(crate) fn left_running(&self, terminal: &str) -> LeftRunning {
        let Some(shell) = self.work.shell_of(terminal) else {
            return LeftRunning::Nothing {};
        };
        let of = OfTalk::new(Whose::Panel, terminal);
        let is_said = self.talks.of(&of, Talk::left_running) == Some(RunsOn::MayBe);
        match (self.app.runs_under)(shell) {
            // A helper of the agent is no command, and is told of by the agent alone.
            LeftRunning::Nothing {} if is_said => LeftRunning::NotKnown {},
            found => found,
        }
    }
}
