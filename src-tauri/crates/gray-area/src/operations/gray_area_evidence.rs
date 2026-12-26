use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};
use granted_vault::{AskedVault, GrantedVault, VaultRefused, resolve_binding};

use crate::evidence::CheckEvidence;
use crate::left_out::{CheckedVault, LeftOut};
use crate::reads::Reads;
use crate::scope::vault_digest;
use crate::stop::GrayAreaStop as Stop;
use crate::{read_evidence, same_folder};

pub(crate) struct GrayAreaEvidence;

/// No name or digest is longer, in characters.
const MOST: usize = 4096;
/// More than a check reads, so that one asked for too many says so itself.
const MOST_UIDS: usize = 10_000;

#[wire(input)]
pub(crate) struct GrayAreaEvidenceInput {
    vault_path: AskedVault,
    project_slug: Text<MOST>,
    selected_uids: List<Text<MOST>, MOST_UIDS>,
    /// The connection whose folder the person agreed to have read.
    expected_binding_digest: Text<MOST>,
}

#[wire(output)]
pub(crate) enum EvidenceRead {
    Read {
        evidence: Box<CheckEvidence>,
    },
    Stopped {
        why: Stop,
        /// The documents whose `uid` does not tell them apart: the check read the folder without them,
        /// which may be what stopped it.
        left_out: Vec<LeftOut>,
    },
}

impl Operation for GrayAreaEvidence {
    const NAME: &'static str = "gray_area_evidence";
    const SUMMARY: &'static str =
        "What the chosen documents say beside what the connected code does.";
}

impl Fetch for GrayAreaEvidence {
    /// The reader program is started twice and stops itself after a minute each time.
    const DEADLINE: Duration = Duration::from_mins(5);
    type Input = GrayAreaEvidenceInput;
    type Output = EvidenceRead;
    type Failure = VaultRefused;

    fn subject(input: &GrayAreaEvidenceInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GrayAreaEvidence> for Reads {
    fn fetch(
        &self,
        input: GrayAreaEvidenceInput,
        _: &Budget,
    ) -> Result<EvidenceRead, Halt<VaultRefused>> {
        let vault = input.vault_path.granted().map_err(Halt::Refused)?;
        Ok(evidence_of(&vault, &input).unwrap_or_else(|why| EvidenceRead::Stopped {
            why,
            left_out: Vec::new(),
        }))
    }
}

fn evidence_of(vault: &GrantedVault, input: &GrayAreaEvidenceInput) -> Result<EvidenceRead, Stop> {
    let binding = resolve_binding(vault, input.project_slug.as_str())?;
    same_folder(&binding)?;
    if binding.binding_digest != input.expected_binding_digest.as_str() {
        return Err(Stop::BindingChanged);
    }
    // Taken before the notes may be copied, so words saved in between never pass as the ones read.
    let body_digest = vault_digest(vault)?;
    let checked = CheckedVault::of(vault)?;
    let uids = input.selected_uids.as_slice().iter();
    let read = read_evidence(
        vault,
        &checked,
        input.project_slug.as_str().to_string(),
        uids.map(|uid| uid.as_str().to_string()).collect(),
        binding,
        body_digest,
    );
    Ok(match read {
        Ok(evidence) => EvidenceRead::Read {
            evidence: Box::new(evidence),
        },
        Err(why) => EvidenceRead::Stopped {
            why,
            left_out: checked.left_out().to_vec(),
        },
    })
}
