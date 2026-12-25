use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};

use crate::vault::asked_vault::folders::{AskedFolders, AskedRemovals};
use crate::vault::reads::Reads;
use crate::vault::removal::{NotTold, RemovalsTold, tell};

pub(crate) struct VaultRemovalsTold;

#[wire(input)]
pub(crate) struct VaultRemovalsToldInput {
    /// Every folder on the list, the open one too.
    listed: AskedFolders,
    /// The folders each press would take off.
    removals: AskedRemovals,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RemovalsFailure {
    /// The launch has not read the grants yet.
    NotRead,
    Unreadable,
}

#[lists_codes]
impl FailureCode for RemovalsFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotRead => "folder-list-not-read",
            Self::Unreadable => "folder-list-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotRead => FailureClass::NotNow,
            Self::Unreadable => FailureClass::Outside,
        }
    }
}

impl Operation for VaultRemovalsTold {
    const NAME: &'static str = "vault_removals_told";
    const SUMMARY: &'static str =
        "What taking folders off the folder list takes with it: which maps lose their code.";
}

impl Fetch for VaultRemovalsTold {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = VaultRemovalsToldInput;
    type Output = RemovalsTold;
    type Failure = RemovalsFailure;

    fn subject(input: &VaultRemovalsToldInput) -> Option<Subject> {
        Some(Subject::of(&format!(
            "{:?}",
            (&input.listed, &input.removals)
        )))
    }
}

impl Fetches<VaultRemovalsTold> for Reads {
    fn fetch(
        &self,
        input: VaultRemovalsToldInput,
        budget: &Budget,
    ) -> Result<RemovalsTold, Halt<RemovalsFailure>> {
        let removals: Vec<&[String]> = input.removals.each().collect();
        let choices = self.chosen.chosen();
        tell(input.listed.paths(), &removals, choices, budget).map_err(|why| match why {
            NotTold::Starting => Halt::Refused(RemovalsFailure::NotRead),
            NotTold::Unreadable => Halt::Refused(RemovalsFailure::Unreadable),
            NotTold::Late => Halt::Late,
        })
    }
}
