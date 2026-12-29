use std::path::PathBuf;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record, Turns};
use agent_accounts::AccountId;
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use session_reading::agent_sessions::EndedSession;
use started_work::{
    Ask, EarlierConversation, ForThisTask, LinkedWorktree, Opens, ReportAsked, StartAnswer,
};
use terminal_host::Size;
use uuid::Uuid;

use crate::compositions::ended_sessions::failure::EndedSessionFailure;
use crate::compositions::ended_sessions::reads::Reads;

#[cfg(unix)]
#[cfg(test)]
#[path = "ended_session_go_on_tests.rs"]
pub(crate) mod tests;

const LONGEST_PATH: usize = 4096;

pub(crate) struct EndedSessionGoOn;

#[wire(input)]
pub(crate) struct EndedSessionGoOnInput {
    /// The process the session ran as. Which conversation that was stays in Rust.
    pid: u32,
    /// The project it is shown in. Its worktree has to be one of that project's.
    repository_path: Text<LONGEST_PATH>,
    /// The id the new task gets.
    task: Text<36>,
    cols: u16,
    rows: u16,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum EndedSessionWentOn {
    InATerminal,
    /// The task stands on the list, and Claude Code did not open in it: its row says why.
    WithoutAgent,
}

pub(crate) struct Wanted {
    pid: u32,
    repository: PathBuf,
    task: Uuid,
    size: Size,
}

#[derive(PartialEq, Eq)]
pub(crate) struct ToGoOnWith {
    ended: EndedSession,
    worktree: LinkedWorktree,
    account: AccountId,
}

impl Operation for EndedSessionGoOn {
    const NAME: &'static str = "ended_session_go_on";
    const SUMMARY: &'static str = "Makes a task of the worktree a session of another app ended in, whose agent opens the same conversation.";
}

impl Act for EndedSessionGoOn {
    type Input = EndedSessionGoOnInput;
    type Shown = ();
    type Did = EndedSessionWentOn;
    type Failure = EndedSessionFailure;
}

impl Performs<EndedSessionGoOn> for Reads {
    type Target = Wanted;
    type Seen = ToGoOnWith;

    fn offer(&self, input: EndedSessionGoOnInput, _: &Budget) -> OfferOf<EndedSessionGoOn, Self> {
        let task = input.task.as_str().parse();
        let wanted = Wanted {
            pid: input.pid,
            repository: input.repository_path.as_str().into(),
            task: task.map_err(|_| Halt::Refused(EndedSessionFailure::NotKnown))?,
            size: Size {
                cols: input.cols,
                rows: input.rows,
            },
        };
        let seen = Performs::<EndedSessionGoOn>::look(self, &wanted).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(wanted, seen)],
        })
    }

    fn look(&self, wanted: &Wanted) -> Result<ToGoOnWith, EndedSessionFailure> {
        let ended = (self.ended_of)(wanted.pid).map_err(EndedSessionFailure::of_session)?;
        let worktree = self.work.worktree_of(&wanted.repository, &ended.folder);
        let worktree = worktree.map_err(|why| EndedSessionFailure::of_start(&why))?;
        let account = (self.account_of)(&ended, &worktree.top);
        Ok(ToGoOnWith {
            account: account?,
            worktree,
            ended,
        })
    }

    fn recorded(wanted: &Wanted, seen: &ToGoOnWith) -> Record {
        Record::default()
            .in_repository(&seen.worktree.repository)
            .name("task", &wanted.task.to_string())
            .name("branch", &seen.worktree.branch)
            .place("folder", &seen.worktree.top)
    }

    fn word(did: &EndedSessionWentOn) -> &'static str {
        match did {
            EndedSessionWentOn::InATerminal => "done",
            EndedSessionWentOn::WithoutAgent => "without-agent",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Wanted, ToGoOnWith>,
    ) -> Became<EndedSessionWentOn, EndedSessionFailure> {
        let (wanted, seen) = (cleared.target(), cleared.seen());
        let Some(branch) = Text::of(seen.worktree.branch.clone()) else {
            return Became::NotDone(EndedSessionFailure::WorktreeGone);
        };
        // Asked at the press alone, as the person's shell starts for it.
        let signed_in = self.work.opens_signed_in(seen.account, &seen.worktree.top);
        if let Err(why) = signed_in {
            return Became::NotDone(EndedSessionFailure::of_account(&why));
        }
        // That can take seconds, in which it may have been opened elsewhere.
        match (self.ended_of)(wanted.pid) {
            Ok(ended) if ended == seen.ended => {}
            Ok(_) => return Became::NotDone(EndedSessionFailure::Runs),
            Err(why) => return Became::NotDone(EndedSessionFailure::of_session(why)),
        }
        let ask = Ask {
            id: wanted.task,
            repository: seen.worktree.repository.clone(),
            message: String::new(),
            branch: None,
            own: ForThisTask {
                goes_on_with: Some(branch),
                opens: Opens::Agent,
                ..ForThisTask::default()
            },
            conversation: Some(EarlierConversation {
                id: seen.ended.session,
                ran_in: seen.worktree.top.clone(),
            }),
            report: ReportAsked::No,
            account: seen.account,
            size: wanted.size,
        };
        // No turn is taken for it: the worktree is there, so nothing of the repository is made.
        match self.work.start(&Turns::of_the_app(), &ask) {
            StartAnswer::Started { .. } | StartAnswer::AlreadyStarted { .. } => {
                Became::Done(EndedSessionWentOn::InATerminal)
            }
            StartAnswer::WithoutAgent { .. } => Became::Done(EndedSessionWentOn::WithoutAgent),
            StartAnswer::Refused { why } => Became::NotDone(EndedSessionFailure::of_start(&why)),
            StartAnswer::Failed { .. } => Became::NotDone(EndedSessionFailure::NotOpened),
        }
    }

    fn claims(targets: &[(Wanted, ToGoOnWith)]) -> Vec<Claim> {
        let folders = targets.iter().map(|(_, seen)| &seen.worktree.top);
        folders.map(|folder| Claim::file(folder)).collect()
    }
}
