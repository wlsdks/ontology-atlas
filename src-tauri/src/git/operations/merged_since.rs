use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::git::briefing::last_work::UnreadWork;
use crate::git::briefing::since_look::{MergedSinceRead, WhichLook, merged_since};
use crate::git::reads::Reads;
use crate::vault::AskedVault;

pub(crate) struct MergedSince;

const LONGEST_SLUG: usize = 4096;

#[wire(input)]
pub(crate) struct MergedSinceInput {
    pub(crate) vault_path: AskedVault,
    /// The project whose bound code is read; empty for the repository around the folder.
    pub(crate) project_slug: Text<LONGEST_SLUG>,
    pub(crate) which: WhichLook,
}

impl Operation for MergedSince {
    const NAME: &'static str = "merged_since";
    const SUMMARY: &'static str = "Where the list of changes merged since the person last looked starts, and when the remote was last asked.";
}

impl Fetch for MergedSince {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = MergedSinceInput;
    type Output = MergedSinceRead;
    type Failure = Infallible;

    fn subject(input: &MergedSinceInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<MergedSince> for Reads {
    fn fetch(
        &self,
        input: MergedSinceInput,
        budget: &Budget,
    ) -> Result<MergedSinceRead, Halt<Infallible>> {
        let Ok(vault) = input.vault_path.granted() else {
            return Ok(MergedSinceRead::Unread {
                why: UnreadWork::Unreadable,
            });
        };
        let project = input.project_slug.as_str();
        Ok(merged_since(&vault, project, input.which, budget)?)
    }
}
