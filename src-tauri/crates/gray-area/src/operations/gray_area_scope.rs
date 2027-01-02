use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use granted_vault::{
    AskedVault, GrantedVault, SourceRefusal, VaultRefused, resolve_binding_metadata,
};

use crate::evidence::SourceId;
use crate::reads::Reads;
use crate::stop::GrayAreaStop as Stop;
use crate::{MAX_FILES, refuse_where_no_check_runs, same_folder};

/// Asked before the press that reads code, so the person sees which folder that would be.
pub(crate) struct GrayAreaScope;

/// No path, name or digest is longer, in characters.
const MOST: usize = 4096;

#[wire(input)]
pub(crate) struct GrayAreaScopeInput {
    vault_path: AskedVault,
    project_slug: Text<MOST>,
    /// The folder a person just chose in the system's dialog, where the check asked for one.
    picked: Option<PickedSource>,
}

#[wire(input)]
pub(crate) struct PickedSource {
    source_path: Text<MOST>,
    /// The connection the person was asked about.
    expected_binding_digest: Text<MOST>,
}

#[wire(output)]
pub(crate) enum ScopeRead {
    Ready {
        source_path: String,
        source_id: SourceId,
        binding_digest: String,
        max_files: Count,
    },
    /// Atlas may not read the connected folder until the person chooses it once.
    NeedsAccess {
        source_path: String,
        binding_digest: String,
        /// A newer Atlas wrote the list of folders, so the choice is kept only until Atlas quits.
        is_until_quit: bool,
    },
    Stopped {
        why: Stop,
    },
}

impl Operation for GrayAreaScope {
    const NAME: &'static str = "gray_area_scope";
    const SUMMARY: &'static str = "The code folder a check of this project would read.";
}

impl Fetch for GrayAreaScope {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = GrayAreaScopeInput;
    type Output = ScopeRead;
    type Failure = VaultRefused;

    fn subject(input: &GrayAreaScopeInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GrayAreaScope> for Reads {
    fn fetch(
        &self,
        input: GrayAreaScopeInput,
        _: &Budget,
    ) -> Result<ScopeRead, Halt<VaultRefused>> {
        let vault = input.vault_path.granted().map_err(Halt::Refused)?;
        Ok(scope_of(&vault, &input).unwrap_or_else(|why| ScopeRead::Stopped { why }))
    }
}

fn scope_of(vault: &GrantedVault, input: &GrayAreaScopeInput) -> Result<ScopeRead, Stop> {
    refuse_where_no_check_runs()?;
    let binding = resolve_binding_metadata(vault, input.project_slug.as_str())?;
    if binding.rejection().is_some() {
        return Err(Stop::SourceRejected);
    }
    if let Some(picked) = &input.picked {
        if picked.expected_binding_digest.as_str() != binding.binding_digest {
            return Err(Stop::BindingChanged);
        }
        if !binding.is_at(picked.source_path.as_str()) {
            return Err(Stop::SourceSelectionMismatch);
        }
    }
    if let Err(code) = binding.granted() {
        let refusal = SourceRefusal::of(code);
        if refusal == SourceRefusal::Unreadable {
            return Err(Stop::SourceUnavailable);
        }
        return Ok(ScopeRead::NeedsAccess {
            source_path: binding.path_text(),
            binding_digest: binding.binding_digest,
            is_until_quit: refusal == SourceRefusal::UngrantedNewer,
        });
    }
    same_folder(&binding)?;
    Ok(ScopeRead::Ready {
        source_path: binding.path_text(),
        source_id: SourceId(binding.source_id),
        binding_digest: binding.binding_digest,
        max_files: Count::of(MAX_FILES as u64),
    })
}
