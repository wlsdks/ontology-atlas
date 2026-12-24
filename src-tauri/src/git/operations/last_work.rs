use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::git::asked_vault::AskedVault;
use crate::git::briefing::last_work::{LastWorkRead, UnreadWork, last_work_of};
use crate::git::reads::Reads;

pub(crate) struct LastWork;

#[wire(input)]
pub(crate) struct LastWorkInput {
    pub(crate) vault_path: AskedVault,
}

impl Operation for LastWork {
    const NAME: &'static str = "last_work";
    const SUMMARY: &'static str = "The newest finished work that changed code in the repository a map stands for, with each code file it changed.";
}

impl Fetch for LastWork {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = LastWorkInput;
    type Output = LastWorkRead;
    type Failure = Infallible;

    fn subject(input: &LastWorkInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<LastWork> for Reads {
    fn fetch(
        &self,
        input: LastWorkInput,
        budget: &Budget,
    ) -> Result<LastWorkRead, Halt<Infallible>> {
        let Ok(vault) = input.vault_path.granted() else {
            return Ok(LastWorkRead::Unread {
                why: UnreadWork::Unreadable,
            });
        };
        Ok(last_work_of(&vault, budget)?)
    }
}
