//! The fetch of one file of a vault's `.ontology-atlas/`. All but its name, its summary and what it is
//! told as (`vault_records::VaultRecord`) is the same for every such file, and is here.

use std::marker::PhantomData;
use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};
use vault_records::VaultRecord;
use vault_records::log::Pass;

use super::asked_vault::{AskedVault, VaultRefused};
use super::reads::Reads;

/// The operation that tells one file. Its own file names it with `type` and implements `Operation`.
pub(crate) struct RecordOf<Told>(PhantomData<Told>);

#[wire(input)]
pub(crate) struct VaultRecordAsked {
    pub(super) vault_path: AskedVault,
}

/// Why it is not known what the file holds, which is not a vault without the file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RecordFailure {
    Vault(VaultRefused),
    Unreadable,
}

#[lists_codes]
impl FailureCode for RecordFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::Unreadable => "vault-record-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::Unreadable => FailureClass::Outside,
        }
    }
}

impl<Told: VaultRecord> Fetch for RecordOf<Told>
where
    Self: Operation,
{
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = VaultRecordAsked;
    type Output = Told;
    type Failure = RecordFailure;

    fn subject(asked: &VaultRecordAsked) -> Option<Subject> {
        Some(asked.vault_path.subject())
    }
}

impl<Told: VaultRecord> Fetches<RecordOf<Told>> for Reads
where
    RecordOf<Told>: Operation,
{
    fn fetch(&self, asked: VaultRecordAsked, budget: &Budget) -> Result<Told, Halt<RecordFailure>> {
        let vault = asked
            .vault_path
            .granted()
            .map_err(|refused| Halt::Refused(RecordFailure::Vault(refused)))?;
        match vault.read_record(Told::FILE, |file| {
            Told::read(file, || budget.left().is_err())
        }) {
            Ok(None) => Ok(Told::ABSENT),
            Ok(Some(Pass::ToTheEnd(told))) => Ok(told),
            Ok(Some(Pass::OutOfTime)) => Err(Halt::Late),
            Err(error) => {
                log::debug!("{} was not read: {error}", Told::FILE);
                Err(Halt::Refused(RecordFailure::Unreadable))
            }
        }
    }
}
