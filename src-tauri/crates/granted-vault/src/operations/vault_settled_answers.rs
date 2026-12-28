use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::asked_vault::{AskedVault, VaultRefused};
use crate::reads::Reads;

pub(crate) struct VaultSettledAnswers;

#[wire(input)]
pub(crate) struct VaultSettledAnswersInput {
    vault_path: AskedVault,
    /// `en`, `ko`, ...: the language documents are named in.
    locale: Text<16>,
}

/// One dated answer a concept document holds, with what the map calls the document.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SettledAnswer {
    /// The document it stands in, by its path without `.md`.
    pub slug: String,
    /// The line of the file it starts on.
    pub line: Count,
    /// The answer on one line, without its dated mark.
    pub text: String,
    /// `(a person's answer, YYYY-MM-DD)`, spelled as the request spells it.
    pub stamp: String,
    /// `YYYY-MM-DD`.
    pub date: String,
    pub name: Option<String>,
    pub domain: Option<String>,
}

impl From<vault_document::SettledAnswer> for SettledAnswer {
    fn from(read: vault_document::SettledAnswer) -> Self {
        Self {
            slug: read.slug,
            line: Count::of(read.line as u64),
            text: read.text,
            stamp: read.stamp,
            date: read.date,
            name: read.concept.name,
            domain: read.concept.domain,
        }
    }
}

impl Operation for VaultSettledAnswers {
    const NAME: &'static str = "vault_settled_answers";
    const SUMMARY: &'static str = "The newest answers a person gave in the documents of a vault.";
}

impl Fetch for VaultSettledAnswers {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = VaultSettledAnswersInput;
    type Output = Vec<SettledAnswer>;
    type Failure = VaultRefused;

    fn subject(input: &VaultSettledAnswersInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<VaultSettledAnswers> for Reads {
    fn fetch(
        &self,
        input: VaultSettledAnswersInput,
        _: &Budget,
    ) -> Result<Vec<SettledAnswer>, Halt<VaultRefused>> {
        let vault = input.vault_path.granted().map_err(Halt::Refused)?;
        let root = vault
            .open()
            .map_err(|_| Halt::Refused(VaultRefused::Unreadable))?;
        let answers = vault_document::settled_answers(&root, input.locale.as_str());
        Ok(answers.into_iter().map(SettledAnswer::from).collect())
    }
}

#[cfg(test)]
#[path = "vault_settled_answers_tests.rs"]
mod tests;
