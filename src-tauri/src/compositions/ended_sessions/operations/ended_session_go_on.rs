use std::path::{Path, PathBuf};

use crate::agent_sessions::EndedSession;
use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record, Turn};
use agent_accounts::OpensOn;
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use started_work::{
    Ask, EarlierConversation, ForThisTask, LinkedWorktree, Opens, ReportAsked, StartAnswer,
    WhereItRan,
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
    /// The project it is shown in. The folder it ran in has to be one of that project's.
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
    /// It ran in the project's own folder, where no task works: a terminal of that folder has it.
    InOwnFolder {
        folder: String,
        terminal: String,
    },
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
    place: WhereItRan,
    account: OpensOn,
}

impl Operation for EndedSessionGoOn {
    const NAME: &'static str = "ended_session_go_on";
    const SUMMARY: &'static str = "Opens the conversation of another app's ended session, in a task of its worktree, on a new branch where it has none, or in a terminal of the project's folder.";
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
        let place = self.place_of(wanted, &ended)?;
        let account = (self.account_of)(&ended, place.top());
        Ok(ToGoOnWith {
            account: account?,
            place,
            ended,
        })
    }

    fn recorded(wanted: &Wanted, seen: &ToGoOnWith) -> Record {
        let record = Record::default()
            .in_repository(seen.place.repository())
            .place("folder", seen.place.top());
        match &seen.place {
            WhereItRan::Worktree(worktree) => record
                .name("task", &wanted.task.to_string())
                .name("branch", &worktree.branch),
            WhereItRan::WithoutBranch(_) => record
                .name("task", &wanted.task.to_string())
                .name("branch", "a new one"),
            WhereItRan::OwnFolder(_) => record,
        }
    }

    fn word(did: &EndedSessionWentOn) -> &'static str {
        match did {
            EndedSessionWentOn::InATerminal => "done",
            EndedSessionWentOn::WithoutAgent => "without-agent",
            EndedSessionWentOn::InOwnFolder { .. } => "in-own-folder",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Wanted, ToGoOnWith>,
    ) -> Became<EndedSessionWentOn, EndedSessionFailure> {
        let (wanted, seen) = (cleared.target(), cleared.seen());
        // Asked at the press alone, as the person's shell starts for it.
        let signed_in = self.work.opens_signed_in(&seen.account, seen.place.top());
        let account = match signed_in {
            Ok(address) => seen.account.clone().held_to(address),
            Err(why) => return Became::NotDone(EndedSessionFailure::of_account(&why)),
        };
        let Some(account) = account else {
            return Became::NotDone(EndedSessionFailure::SignInNotTold);
        };
        // That can take seconds, in which it may have been opened elsewhere.
        match (self.ended_of)(wanted.pid) {
            Ok(ended) if ended == seen.ended => {}
            Ok(_) => return Became::NotDone(EndedSessionFailure::Runs),
            Err(why) => return Became::NotDone(EndedSessionFailure::of_session(why)),
        }
        let went_on = match &seen.place {
            WhereItRan::Worktree(worktree) => self.in_a_task(wanted, seen, account, worktree),
            WhereItRan::WithoutBranch(_) => {
                self.on_a_new_branch(wanted, seen, account, cleared.turn())
            }
            WhereItRan::OwnFolder(folder) => self.in_own_folder(wanted, seen, &account, folder),
        };
        went_on.map_or_else(Became::NotDone, Became::Done)
    }

    fn claims(targets: &[(Wanted, ToGoOnWith)]) -> Vec<Claim> {
        let claims = targets.iter().flat_map(|(_, seen)| {
            let makes_a_branch = matches!(seen.place, WhereItRan::WithoutBranch(_));
            let repository = makes_a_branch.then(|| Claim::repository(seen.place.repository()));
            repository
                .into_iter()
                .chain([Claim::file(seen.place.top())])
        });
        claims.collect()
    }
}

type WentOn = Result<EndedSessionWentOn, EndedSessionFailure>;

impl Reads {
    fn place_of(
        &self,
        wanted: &Wanted,
        ended: &EndedSession,
    ) -> Result<WhereItRan, EndedSessionFailure> {
        let place = self.work.where_it_ran(&wanted.repository, &ended.folder);
        place.map_err(|why| EndedSessionFailure::of_start(&why))
    }

    fn in_a_task(
        &self,
        wanted: &Wanted,
        seen: &ToGoOnWith,
        account: OpensOn,
        worktree: &LinkedWorktree,
    ) -> WentOn {
        let branch = Text::of(worktree.branch.clone()).ok_or(EndedSessionFailure::WorktreeGone)?;
        let ask = Ask {
            id: wanted.task,
            repository: worktree.repository.clone(),
            message: String::new(),
            branch: None,
            own: ForThisTask {
                goes_on_with: Some(branch),
                opens: Opens::Agent,
                ..ForThisTask::default()
            },
            conversation: Some(EarlierConversation {
                id: seen.ended.session,
                ran_in: worktree.top.clone(),
            }),
            report: ReportAsked::No,
            ticket: None,
            account,
            size: wanted.size,
        };
        match self.work.start_in_what_is_there(&ask) {
            StartAnswer::Started { .. } | StartAnswer::AlreadyStarted { .. } => {
                Ok(EndedSessionWentOn::InATerminal)
            }
            StartAnswer::WithoutAgent { .. } => Ok(EndedSessionWentOn::WithoutAgent),
            StartAnswer::Refused { why } => Err(EndedSessionFailure::of_start(&why)),
            StartAnswer::Failed { .. } => Err(EndedSessionFailure::NotOpened),
        }
    }

    /// Where no task came of it, the worktree stands without a branch again.
    fn on_a_new_branch(
        &self,
        wanted: &Wanted,
        seen: &ToGoOnWith,
        account: OpensOn,
        turn: &Turn,
    ) -> WentOn {
        // The question who is signed in can take seconds, in which somebody may have gone to another commit.
        let WhereItRan::WithoutBranch(worktree) = self
            .place_of(wanted, &seen.ended)
            .ok()
            .filter(|place| *place == seen.place)
            .ok_or(EndedSessionFailure::WorktreeGone)?
        else {
            return Err(EndedSessionFailure::WorktreeGone);
        };
        let on_it = self.work.puts_on_a_branch(turn, &worktree);
        let on_it = on_it.map_err(|why| EndedSessionFailure::of_start(&why))?;
        let went_on = self.in_a_task(wanted, seen, account, &on_it);
        // A task that Atlas's own end broke off as it opened stays on the list, and so does its branch.
        if went_on.is_err() && self.work.task(wanted.task).is_none() {
            self.work.takes_off_the_branch(turn, &worktree, &on_it);
        }
        went_on
    }

    fn in_own_folder(
        &self,
        wanted: &Wanted,
        seen: &ToGoOnWith,
        account: &OpensOn,
        folder: &Path,
    ) -> WentOn {
        let session = seen.ended.session;
        let opened = self
            .work
            .goes_on_in_own_folder(folder, account, session, wanted.size);
        Ok(EndedSessionWentOn::InOwnFolder {
            terminal: opened.map_err(|why| EndedSessionFailure::of_start(&why))?,
            folder: folder.to_string_lossy().into_owned(),
        })
    }
}
