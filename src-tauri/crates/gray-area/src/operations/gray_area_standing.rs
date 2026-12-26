use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};
use granted_vault::{AskedVault, VaultRefused};

use crate::evidence::{EvidenceBasis, SourceId};
use crate::reads::Reads;
use crate::{MOST_CHOSEN, MOST_FOLDERS, MOST_WITNESSES, SeenFile, still_stands};

/// Asked before anything is done with what a check found.
pub(crate) struct GrayAreaStanding;

/// No path, name or digest is longer, in characters.
const MOST: usize = 4096;

#[wire(input)]
pub(crate) struct GrayAreaStandingInput {
    vault_path: AskedVault,
    /// The `basis` of the check, as it was answered.
    basis: ToldBasis,
    /// The code files whose lines it showed.
    seen: List<ToldFile, MOST_WITNESSES>,
}

#[wire(input)]
pub(crate) struct ToldBasis {
    project_slug: Text<MOST>,
    selected_uids: List<Text<MOST>, MOST_CHOSEN>,
    source_id: Text<MOST>,
    source_fingerprint: Text<MOST>,
    source_roots: List<Text<MOST>, MOST_FOLDERS>,
    graph_digest: Text<MOST>,
    body_digest: Text<MOST>,
    binding_digest: Text<MOST>,
}

#[wire(input)]
pub(crate) struct ToldFile {
    path: Text<MOST>,
    full_file_sha256: Text<MOST>,
}

impl From<ToldBasis> for EvidenceBasis {
    fn from(told: ToldBasis) -> Self {
        let text = |text: &Text<MOST>| text.as_str().to_string();
        Self {
            project_slug: text(&told.project_slug),
            selected_uids: told.selected_uids.as_slice().iter().map(text).collect(),
            source_id: SourceId(text(&told.source_id)),
            source_fingerprint: text(&told.source_fingerprint),
            source_roots: told.source_roots.as_slice().iter().map(text).collect(),
            graph_digest: text(&told.graph_digest),
            body_digest: text(&told.body_digest),
            binding_digest: text(&told.binding_digest),
        }
    }
}

impl Operation for GrayAreaStanding {
    const NAME: &'static str = "gray_area_standing";
    const SUMMARY: &'static str =
        "Whether the documents and the code are still what a check read.";
}

impl Fetch for GrayAreaStanding {
    const DEADLINE: Duration = Duration::from_mins(2);
    type Input = GrayAreaStandingInput;
    type Output = bool;
    type Failure = VaultRefused;

    fn subject(input: &GrayAreaStandingInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GrayAreaStanding> for Reads {
    fn fetch(
        &self,
        input: GrayAreaStandingInput,
        budget: &Budget,
    ) -> Result<bool, Halt<VaultRefused>> {
        let vault = input.vault_path.granted().map_err(Halt::Refused)?;
        let seen: Vec<SeenFile<'_>> = input
            .seen
            .as_slice()
            .iter()
            .map(|file| SeenFile {
                path: file.path.as_str(),
                sha256: file.full_file_sha256.as_str(),
            })
            .collect();
        // What can no longer be read is not what was read.
        Ok(still_stands(&vault, &input.basis.into(), &seen, budget).unwrap_or(false))
    }
}
