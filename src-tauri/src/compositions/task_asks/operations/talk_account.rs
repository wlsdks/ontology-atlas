use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Text, wire};
use uuid::Uuid;

use super::panel_talks::TalksOf;
use crate::compositions::task_asks::panels::PanelTalk;
use crate::compositions::task_asks::program_of_talk::ProgramOfTalk;
use crate::compositions::task_asks::reads::Reads;

const LONGEST_ID: usize = 64;

pub(crate) struct TalkAccount;

#[wire(input)]
pub(crate) struct TalkAccountInput {
    of: TalksOf,
    /// The conversation that is asked about, by its id. `None` for one that would begin now.
    opened: Option<Text<LONGEST_ID>>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct TalkAccountTold {
    /// `None` where the person has one account alone, or it cannot be told: the start then says why.
    account: Option<AnsweringAccount>,
}

/// The account of Claude Code that answers.
#[wire(output)]
#[derive(Debug)]
pub(crate) enum AnsweringAccount {
    /// Whichever a terminal opens. `None` until the person names it.
    TheTerminals {
        name: Option<String>,
    },
    OfTheList {
        name: String,
    },
}

impl Operation for TalkAccount {
    const NAME: &'static str = "talk_account";
    const SUMMARY: &'static str =
        "Which account of Claude Code answers in a conversation, where the person has several.";
}

impl Fetch for TalkAccount {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TalkAccountInput;
    type Output = TalkAccountTold;
    type Failure = Infallible;
}

impl Fetches<TalkAccount> for Reads {
    fn fetch(
        &self,
        input: TalkAccountInput,
        _: &Budget,
    ) -> Result<TalkAccountTold, Halt<Infallible>> {
        Ok(TalkAccountTold {
            account: self.answering_account(&input),
        })
    }
}

impl Reads {
    fn answering_account(&self, input: &TalkAccountInput) -> Option<AnsweringAccount> {
        let run = input.of.run();
        let place = self.app.place_of(&input.of.folder, &run).ok()?;
        let opened = input.opened.as_ref();
        let opened = opened.and_then(|id| Uuid::parse_str(id.as_str()).ok());
        let talk = opened.and_then(|id| self.kept_talk(place.folder(), run, id));
        // One that is blank begins on the account of the next one, unless its agent runs.
        let has_its_own = |talk: &Arc<PanelTalk>| {
            talk.program == ProgramOfTalk::ClaudeCode && (!talk.is_blank() || self.runs_here(talk))
        };
        let account = match talk.filter(has_its_own) {
            Some(talk) => talk.line().account,
            None => self
                .account_of_a_new_talk(ProgramOfTalk::ClaudeCode, place.folder())
                .ok()?,
        };
        match account {
            Some(account) => Some(AnsweringAccount::OfTheList { name: account.name }),
            None => self
                .work
                .has_several_accounts()
                .then(|| AnsweringAccount::TheTerminals {
                    name: self.work.name_of_the_terminals_account(),
                }),
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "talk_account_tests.rs"]
mod tests;
