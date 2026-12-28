use std::time::Duration;

use atlas_contract::{
    Budget, Count, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, Text,
    lists_codes, wire,
};

use crate::asked_vault::{AskedVault, VaultRefused};
use crate::reads::Reads;

pub(crate) struct VaultOpenLines;

#[wire(input)]
pub(crate) struct VaultOpenLinesInput {
    vault_path: AskedVault,
    /// `en`, `ko`, ...: the language documents are named in.
    locale: Text<16>,
}

/// One paragraph or open question of a document's uncertainty section.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenLine {
    /// The document it stands in, by its path without `.md`.
    pub slug: String,
    /// What the map calls that document.
    pub concept: String,
    /// The line of the file it starts on.
    pub line: Count,
    /// The document's own words, on one line.
    pub statement: String,
    /// The heading it stands under, as written.
    pub section: String,
}

/// A domain document.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenLinesDomain {
    pub slug: String,
    pub name: String,
}

/// The lines of one domain's documents.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DomainOpenLines {
    /// `null`: the documents name no domain of the vault.
    pub domain: Option<OpenLinesDomain>,
    pub lines: Vec<OpenLine>,
}

/// What the documents say they do not know: the domain with the most lines first, those without a
/// domain last.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenLines {
    pub domains: Vec<DomainOpenLines>,
    pub documents_read: Count,
    /// Damaged or refused, and left out.
    pub documents_unreadable: Count,
}

impl From<vault_document::OpenLines> for OpenLines {
    fn from(read: vault_document::OpenLines) -> Self {
        let line = |line: vault_document::OpenLine| OpenLine {
            slug: line.slug,
            concept: line.concept,
            line: Count::of(line.line as u64),
            statement: line.statement,
            section: line.section,
        };
        let domains = read
            .domains
            .into_iter()
            .map(|group| DomainOpenLines {
                domain: group.domain.map(|domain| OpenLinesDomain {
                    slug: domain.slug,
                    name: domain.name,
                }),
                lines: group.lines.into_iter().map(line).collect(),
            })
            .collect();
        Self {
            domains,
            documents_read: Count::of(read.documents_read as u64),
            documents_unreadable: Count::of(read.documents_unreadable as u64),
        }
    }
}

/// Why nobody can say what the documents leave open. A document that is not read is counted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum OpenLinesFailure {
    Vault(VaultRefused),
}

#[lists_codes]
impl FailureCode for OpenLinesFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
        }
    }
}

impl Operation for VaultOpenLines {
    const NAME: &'static str = "vault_open_lines";
    const SUMMARY: &'static str = "What the documents of a vault say they do not know, by domain.";
}

impl Fetch for VaultOpenLines {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = VaultOpenLinesInput;
    type Output = OpenLines;
    type Failure = OpenLinesFailure;

    fn subject(input: &VaultOpenLinesInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<VaultOpenLines> for Reads {
    fn fetch(
        &self,
        input: VaultOpenLinesInput,
        _: &Budget,
    ) -> Result<OpenLines, Halt<OpenLinesFailure>> {
        let refused = |refused| Halt::Refused(OpenLinesFailure::Vault(refused));
        let vault = input.vault_path.granted().map_err(refused)?;
        let root = vault
            .open()
            .map_err(|_| refused(VaultRefused::Unreadable))?;
        Ok(vault_document::open_lines(&root, input.locale.as_str()).into())
    }
}

#[cfg(test)]
#[path = "vault_open_lines_tests.rs"]
mod tests;
