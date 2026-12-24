use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::git::asked_vault::AskedVault;
use crate::git::asked_vault::commits::AskedCommits;
use crate::git::briefing::evidence_changes::{EvidenceChanges as Told, evidence_changes_of};
use crate::git::briefing::last_work::UnreadWork;
use crate::git::reads::Reads;

/// Longer than any path a platform opens.
const MOST: usize = 32_768;

pub(crate) struct EvidenceChanges;

#[wire(input)]
pub(crate) struct EvidenceChangesInput {
    pub(crate) vault_path: AskedVault,
    /// The document's path in the vault.
    pub(crate) document: Text<MOST>,
    /// The connected code folder its evidence is in; `null` for the repository around the vault.
    pub(crate) source: Option<Text<MOST>>,
    pub(crate) commits: AskedCommits,
}

impl Operation for EvidenceChanges {
    const NAME: &'static str = "evidence_changes";
    const SUMMARY: &'static str =
        "What each named commit changed in the code files one document of the open folder cites.";
}

impl Fetch for EvidenceChanges {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = EvidenceChangesInput;
    type Output = Told;
    type Failure = Infallible;

    fn subject(input: &EvidenceChangesInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<EvidenceChanges> for Reads {
    fn fetch(
        &self,
        input: EvidenceChangesInput,
        budget: &Budget,
    ) -> Result<Told, Halt<Infallible>> {
        let EvidenceChangesInput {
            vault_path,
            document,
            source,
            commits,
        } = input;
        let Ok(vault) = vault_path.granted() else {
            return Ok(Told::Unread {
                why: UnreadWork::Unreadable,
            });
        };
        Ok(evidence_changes_of(
            &vault,
            document.as_str(),
            source.as_ref().map(Text::as_str),
            &commits,
            budget,
        )?)
    }
}
