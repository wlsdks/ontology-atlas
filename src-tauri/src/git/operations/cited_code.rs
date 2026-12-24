use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};

use crate::git::reads::Reads;
use crate::git::recheck::cited::{self, AskedDocuments, Unread};
use crate::vault::{AskedVault, VaultRefused};

pub(crate) struct CitedCode;

#[wire(input)]
pub(crate) struct CitedCodeInput {
    vault_path: AskedVault,
    documents: AskedDocuments,
    with_lines: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CitedCodeFailure {
    Vault(VaultRefused),
    Unreadable,
}

#[lists_codes]
impl FailureCode for CitedCodeFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::Unreadable => "cited-code-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::Unreadable => FailureClass::Outside,
        }
    }
}

impl Operation for CitedCode {
    const NAME: &'static str = "cited_code";
    const SUMMARY: &'static str = "For each document of a map, the code lines it gives as its evidence and how many of them changed since it was last checked.";
}

impl Fetch for CitedCode {
    const DEADLINE: Duration = Duration::from_secs(60);
    type Input = CitedCodeInput;
    type Output = Vec<cited::CitedCode>;
    type Failure = CitedCodeFailure;

    fn subject(input: &CitedCodeInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<CitedCode> for Reads {
    fn fetch(
        &self,
        input: CitedCodeInput,
        budget: &Budget,
    ) -> Result<Vec<cited::CitedCode>, Halt<CitedCodeFailure>> {
        let vault = input
            .vault_path
            .granted()
            .map_err(|refused| Halt::Refused(CitedCodeFailure::Vault(refused)))?;
        cited::cited_code(
            &self.kept,
            &vault,
            input.documents,
            input.with_lines,
            budget,
        )
        .map_err(|halt| match halt {
            Halt::Late => Halt::Late,
            Halt::Refused(Unread) => Halt::Refused(CitedCodeFailure::Unreadable),
        })
    }
}
