use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};
use vault_records::activity::{ACTIVITY_LOG, ActivityLog, ENTRIES_SHOWN};
use vault_records::log::Pass;

use crate::vault::asked_vault::{AskedVault, VaultRefused};
use crate::vault::reads::Reads;

pub(crate) struct VaultActivityLog;

#[wire(input)]
pub(crate) struct VaultActivityLogInput {
    vault_path: AskedVault,
}

/// Why there is no log to show, which is not the log of a vault no agent wrote in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ActivityLogFailure {
    Vault(VaultRefused),
    Unreadable,
}

#[lists_codes]
impl FailureCode for ActivityLogFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::Unreadable => "activity-log-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::Unreadable => FailureClass::Outside,
        }
    }
}

impl Operation for VaultActivityLog {
    const NAME: &'static str = "vault_activity_log";
    const SUMMARY: &'static str = "What agents wrote in a vault, from its activity log.";
}

impl Fetch for VaultActivityLog {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = VaultActivityLogInput;
    type Output = ActivityLog;
    type Failure = ActivityLogFailure;

    fn subject(input: &VaultActivityLogInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<VaultActivityLog> for Reads {
    fn fetch(
        &self,
        input: VaultActivityLogInput,
        budget: &Budget,
    ) -> Result<ActivityLog, Halt<ActivityLogFailure>> {
        let vault = input
            .vault_path
            .granted()
            .map_err(|refused| Halt::Refused(ActivityLogFailure::Vault(refused)))?;
        let read = vault.read_record(ACTIVITY_LOG, |log| {
            ActivityLog::read(log, ENTRIES_SHOWN, || budget.left().is_err())
        });
        match read {
            Ok(None) => Ok(ActivityLog::Absent),
            Ok(Some(Pass::ToTheEnd(log))) => Ok(log),
            Ok(Some(Pass::OutOfTime)) => Err(Halt::Late),
            Err(error) => {
                log::debug!("the activity log was not read: {error}");
                Err(Halt::Refused(ActivityLogFailure::Unreadable))
            }
        }
    }
}

#[cfg(test)]
#[path = "vault_activity_log_tests.rs"]
mod tests;
