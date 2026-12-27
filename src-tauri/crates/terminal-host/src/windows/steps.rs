//! What runs in a terminal one after the other: the agent, once more where it refused a conversation, and then
//! the person's shell. On the other systems the line of a shell says the same (`agent_line`).

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use super::command_line::CommandLine;
use super::environment::Environment;
use crate::opening::Agent;
use crate::ruled_run::{NO_PROGRAM, WRAPPED};

/// A refusal in the first minute comes of the conversation. A later one may be the end of a long good one.
const EARLY: Duration = Duration::from_mins(1);
/// Is told of an agent that leaves with what says that none was started, or with more than a page reads.
const OF_NO_KNOWN_KIND: u8 = 126;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Refused {
    Ever,
    Early,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Becomes {
    BegunAnew,
    TheSpare,
}

/// One start of the agent.
pub(super) struct Call {
    pub(super) line: CommandLine,
    /// `None` for the first, which starts whatever was before.
    pub(super) after: Option<(Refused, Becomes)>,
}

pub(crate) struct Steps {
    pub(super) calls: VecDeque<Call>,
    /// The status the agent leaves with where it refuses to go on with a conversation.
    pub(super) refuses_with: u8,
    /// `None` where the terminal ends with the agent.
    pub(super) shell: Option<CommandLine>,
    pub(super) of_the_agent: Environment,
    pub(super) of_the_shell: Environment,
}

/// What a terminal starts next.
pub(crate) struct Next<'a> {
    pub(super) line: CommandLine,
    pub(super) environment: &'a Environment,
    pub(super) becomes: Option<Becomes>,
    /// How the agent stands once it runs.
    pub(super) agent: Agent,
}

impl Next<'_> {
    pub(super) fn is_their_shell(&self) -> bool {
        matches!(self.agent, Agent::Left(_))
    }
}

/// How a program ended.
#[derive(Debug, Clone, Copy)]
pub(super) struct Left {
    pub(super) with: u32,
    /// A hook of it was heard, so it had begun the conversation.
    pub(super) is_heard: bool,
}

impl Steps {
    pub(super) fn first(&mut self) -> Option<Next<'_>> {
        match self.calls.pop_front() {
            Some(call) => Some(self.agent(call)),
            // Its program is not there.
            None => self.their_shell(NO_PROGRAM),
        }
    }

    /// After a program that started at `since` ended. `None` for the end of the terminal. `agent` says how
    /// that one stood.
    pub(super) fn after(
        &mut self,
        left: Left,
        since: Instant,
        agent: Option<Agent>,
    ) -> Option<Next<'_>> {
        if agent != Some(Agent::Running) {
            return None;
        }
        let is_refused = |refused| {
            let is_in_time = refused == Refused::Ever || since.elapsed() < EARLY;
            // Whoever ends a program from outside has it leave with the same number.
            left.with == u32::from(self.refuses_with) && !left.is_heard && is_in_time
        };
        let next = self.calls.pop_front();
        let next = next.filter(|call| call.after.is_some_and(|(refused, _)| is_refused(refused)));
        if let Some(call) = next {
            return Some(self.agent(call));
        }
        self.calls.clear();
        self.their_shell(status(left.with))
    }

    /// The status of an agent whose terminal ends with it. Of what a line of a shell says by a status, none is
    /// said here, so no agent's own is taken for it.
    pub(super) fn left_alone_with(code: u32) -> u8 {
        match status(code) {
            WRAPPED => OF_NO_KNOWN_KIND,
            status => status,
        }
    }

    fn agent(&self, call: Call) -> Next<'_> {
        Next {
            line: call.line,
            environment: &self.of_the_agent,
            becomes: call.after.map(|(_, becomes)| becomes),
            agent: Agent::Running,
        }
    }

    fn their_shell(&mut self, left_with: u8) -> Option<Next<'_>> {
        Some(Next {
            line: self.shell.take()?,
            environment: &self.of_the_shell,
            becomes: None,
            agent: Agent::Left(left_with),
        })
    }
}

/// As the page reads one. Windows has longer ones, which say how a program was cut off.
pub(super) fn status(code: u32) -> u8 {
    let status = u8::try_from(code).ok();
    status
        .filter(|status| *status != NO_PROGRAM)
        .unwrap_or(OF_NO_KNOWN_KIND)
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;

    fn line(name: &str) -> CommandLine {
        CommandLine::of(Path::new(name), &[]).unwrap()
    }

    fn steps(names: &[(&str, Option<(Refused, Becomes)>)]) -> Steps {
        let environment = Environment::none();
        Steps {
            calls: names
                .iter()
                .map(|(name, after)| Call {
                    line: line(name),
                    after: *after,
                })
                .collect(),
            refuses_with: 1,
            shell: Some(line("shell")),
            of_the_agent: environment.clone(),
            of_the_shell: environment,
        }
    }

    fn told(next: Option<Next<'_>>) -> Option<(String, Option<Becomes>, Agent)> {
        next.map(|next| (next.line.to_string(), next.becomes, next.agent))
    }

    #[test]
    fn a_refused_conversation_goes_over_to_the_spare_and_then_begins_anew() {
        let chain = || {
            let mut steps = steps(&[
                ("goes on", None),
                ("spare", Some((Refused::Early, Becomes::TheSpare))),
                ("anew", Some((Refused::Early, Becomes::BegunAnew))),
            ]);
            let first = told(steps.first());
            assert_eq!(first, Some(("goes on".into(), None, Agent::Running)));
            steps
        };
        let (now, runs) = (Instant::now(), Some(Agent::Running));
        let left = |with| Left {
            with,
            is_heard: false,
        };
        let mut refused = chain();
        let spare = Some(("spare".into(), Some(Becomes::TheSpare), Agent::Running));
        assert_eq!(told(refused.after(left(1), now, runs)), spare);
        let anew = Some(("anew".into(), Some(Becomes::BegunAnew), Agent::Running));
        assert_eq!(told(refused.after(left(1), now, runs)), anew);
        let shell = |status| Some(("shell".into(), None, Agent::Left(status)));
        assert_eq!(told(refused.after(left(1), now, runs)), shell(1));
        assert_eq!(
            told(refused.after(left(0), now, Some(Agent::Left(1)))),
            None
        );
        let mut good = chain();
        assert_eq!(told(good.after(left(0), now, runs)), shell(0));
        let mut cut_off = chain();
        let is_heard = Left {
            with: 1,
            is_heard: true,
        };
        assert_eq!(told(cut_off.after(is_heard, now, runs)), shell(1));
        let mut late = chain();
        let long_ago = now.checked_sub(EARLY).unwrap();
        assert_eq!(told(late.after(left(1), long_ago, runs)), shell(1));
    }

    #[test]
    fn only_a_program_that_is_not_there_is_told_as_none() {
        let mut none = steps(&[]);
        let shell = Some(("shell".into(), None, Agent::Left(NO_PROGRAM)));
        assert_eq!(told(none.first()), shell);
        assert_eq!([0, 1, 127, 255].map(status), [0, 1, 126, 255]);
        assert_eq!(status(0xC000_013A), 126);
    }
}
