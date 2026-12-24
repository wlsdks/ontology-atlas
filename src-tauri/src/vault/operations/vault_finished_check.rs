use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};
use vault_records::finished_check::{FINISHED_CHECK, FinishedCheckRead};

use crate::vault::asked_vault::{AskedVault, VaultRefused};
use crate::vault::reads::Reads;

pub(crate) struct VaultFinishedCheck;

#[wire(input)]
pub(crate) struct VaultFinishedCheckInput {
    vault_path: AskedVault,
}

/// Why the last check is not known, which is not a vault without one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FinishedCheckFailure {
    Vault(VaultRefused),
    Unreadable,
}

#[lists_codes]
impl FailureCode for FinishedCheckFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::Unreadable => "finished-check-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::Unreadable => FailureClass::Outside,
        }
    }
}

impl Operation for VaultFinishedCheck {
    const NAME: &'static str = "vault_finished_check";
    const SUMMARY: &'static str = "The last finished map check of a vault.";
}

impl Fetch for VaultFinishedCheck {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = VaultFinishedCheckInput;
    type Output = FinishedCheckRead;
    type Failure = FinishedCheckFailure;

    fn subject(input: &VaultFinishedCheckInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<VaultFinishedCheck> for Reads {
    fn fetch(
        &self,
        input: VaultFinishedCheckInput,
        _budget: &Budget,
    ) -> Result<FinishedCheckRead, Halt<FinishedCheckFailure>> {
        let vault = input
            .vault_path
            .granted()
            .map_err(|refused| Halt::Refused(FinishedCheckFailure::Vault(refused)))?;
        match vault.read_record(FINISHED_CHECK, |file| FinishedCheckRead::read(file)) {
            Ok(read) => Ok(read.unwrap_or(FinishedCheckRead::Absent)),
            Err(error) => {
                log::debug!("the last finished map check was not read: {error}");
                Err(Halt::Refused(FinishedCheckFailure::Unreadable))
            }
        }
    }
}
