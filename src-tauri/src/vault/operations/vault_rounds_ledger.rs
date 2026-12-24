use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};
use vault_records::ledger::{LINES_TOLD, ROUNDS_LEDGER, RoundsLedger};
use vault_records::log::Pass;

use crate::vault::asked_vault::{AskedVault, VaultRefused};
use crate::vault::reads::Reads;

pub(crate) struct VaultRoundsLedger;

#[wire(input)]
pub(crate) struct VaultRoundsLedgerInput {
    vault_path: AskedVault,
}

/// Why there is no run history to show, which is not the history of a vault nothing ran in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RoundsLedgerFailure {
    Vault(VaultRefused),
    Unreadable,
}

#[lists_codes]
impl FailureCode for RoundsLedgerFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::Unreadable => "rounds-ledger-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::Unreadable => FailureClass::Outside,
        }
    }
}

impl Operation for VaultRoundsLedger {
    const NAME: &'static str = "vault_rounds_ledger";
    const SUMMARY: &'static str = "What ran in a vault, from its rounds ledger.";
}

impl Fetch for VaultRoundsLedger {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = VaultRoundsLedgerInput;
    type Output = RoundsLedger;
    type Failure = RoundsLedgerFailure;

    fn subject(input: &VaultRoundsLedgerInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<VaultRoundsLedger> for Reads {
    fn fetch(
        &self,
        input: VaultRoundsLedgerInput,
        budget: &Budget,
    ) -> Result<RoundsLedger, Halt<RoundsLedgerFailure>> {
        let vault = input
            .vault_path
            .granted()
            .map_err(|refused| Halt::Refused(RoundsLedgerFailure::Vault(refused)))?;
        let read = vault.read_record(ROUNDS_LEDGER, |ledger| {
            RoundsLedger::read(ledger, LINES_TOLD, || budget.left().is_err())
        });
        match read {
            Ok(None) => Ok(RoundsLedger::Absent),
            Ok(Some(Pass::ToTheEnd(ledger))) => Ok(ledger),
            Ok(Some(Pass::OutOfTime)) => Err(Halt::Late),
            Err(error) => {
                log::debug!("the rounds ledger was not read: {error}");
                Err(Halt::Refused(RoundsLedgerFailure::Unreadable))
            }
        }
    }
}
