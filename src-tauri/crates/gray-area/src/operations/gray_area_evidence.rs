use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};
use granted_vault::{AskedVault, GrantedVault, VaultRefused, resolve_binding};

use crate::evidence::CheckEvidence;
use crate::left_out::{CheckedVault, LeftOut};
use crate::reads::Reads;
use crate::scope::vault_digest;
use crate::stop::GrayAreaStop as Stop;
use crate::{
    Asked, LONGEST_CHECK, read_evidence, refuse_where_no_check_runs, same_folder, seen_files,
    still_stands,
};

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
    const DEADLINE: Duration = LONGEST_CHECK;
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
        budget: &Budget,
    ) -> Result<EvidenceRead, Halt<VaultRefused>> {
        evidence_of(&input, budget, read_evidence)
    }
}

/// Reads with `read`, then opens the vault anew by its name: a grant taken back, or another folder
/// put in its place meanwhile, ends the check.
pub(super) fn evidence_of(
    input: &GrayAreaEvidenceInput,
    budget: &Budget,
    read: impl FnOnce(&GrantedVault, &CheckedVault<'_>, Asked, &Budget) -> Result<CheckEvidence, Stop>,
) -> Result<EvidenceRead, Halt<VaultRefused>> {
    let stopped = |why, left_out: &[LeftOut]| EvidenceRead::Stopped {
        why,
        left_out: left_out.to_vec(),
    };
    let vault = input.vault_path.granted().map_err(Halt::Refused)?;
    let (asked, checked) = match begun(&vault, input) {
        Ok(begun) => begun,
        Err(why) => return Ok(stopped(why, &[])),
    };
    let evidence = match read(&vault, &checked, asked, budget) {
        Ok(evidence) => evidence,
        Err(why) => return Ok(stopped(why, checked.left_out())),
    };
    let again = input.vault_path.granted().map_err(Halt::Refused)?;
    let seen = seen_files(&evidence.witnesses);
    let stands = still_stands(&again, &evidence.basis, &seen, budget);
    Ok(match stands {
        Ok(true) => EvidenceRead::Read {
            evidence: Box::new(evidence),
        },
        Ok(false) => stopped(Stop::ChangedDuringRead, checked.left_out()),
        Err(why) => stopped(why, checked.left_out()),
    })
}

fn begun<'v>(
    vault: &'v GrantedVault,
    input: &GrayAreaEvidenceInput,
) -> Result<(Asked, CheckedVault<'v>), Stop> {
    refuse_where_no_check_runs()?;
    let binding = resolve_binding(vault, input.project_slug.as_str())?;
    same_folder(&binding)?;
    if binding.binding_digest != input.expected_binding_digest.as_str() {
        return Err(Stop::BindingChanged);
    }
    // Taken before the notes may be copied, so words saved in between never pass as the ones read.
    let body_digest = vault_digest(vault)?;
    let uids = input.selected_uids.as_slice().iter();
    let asked = Asked {
        project_slug: input.project_slug.as_str().to_string(),
        selected_uids: uids.map(|uid| uid.as_str().to_string()).collect(),
        binding,
        body_digest,
    };
    Ok((asked, CheckedVault::of(vault)?))
}
