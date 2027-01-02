use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::changed_code::{ChangeRead, ChangedSince, read_change};
use crate::reads::Reads;
use crate::refuse_where_no_check_runs;
use git_calls::repo::verify_identity;
use granted_vault::resolve_binding;
use granted_vault::{AskedVault, GrantedVault, VaultRefused};

/// Read when a finding opens, since Git looks for secrets in everything between the two commits.
pub(crate) struct GrayAreaChange;

/// No path, name, commit or date is longer, in characters.
const MOST: usize = 4096;

#[wire(input)]
pub(crate) struct GrayAreaChangeInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) project_slug: Text<MOST>,
    /// Where the concept's code lies in the project's own code folder, which no caller names.
    pub(crate) path: Text<MOST>,
    pub(crate) document_commit: Option<Text<MOST>>,
    /// The date Git gives the document, compared with the code's history alone.
    pub(crate) document_date: Text<MOST>,
}

impl Operation for GrayAreaChange {
    const NAME: &'static str = "gray_area_change";
    const SUMMARY: &'static str =
        "The lines of one concept’s code that changed since its document.";
}

impl Fetch for GrayAreaChange {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = GrayAreaChangeInput;
    type Output = ChangeRead;
    type Failure = VaultRefused;

    fn subject(input: &GrayAreaChangeInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GrayAreaChange> for Reads {
    fn fetch(
        &self,
        input: GrayAreaChangeInput,
        _: &Budget,
    ) -> Result<ChangeRead, Halt<VaultRefused>> {
        let vault = input.vault_path.granted().map_err(Halt::Refused)?;
        // Lines nobody could read tell nothing of a secret, so they are withheld as one would be.
        Ok(lines_of(&vault, &input).unwrap_or_else(|error| {
            log::warn!("the changed lines of a finding were not read: {error}");
            ChangeRead::Withheld
        }))
    }
}

fn lines_of(vault: &GrantedVault, input: &GrayAreaChangeInput) -> Result<ChangeRead, String> {
    refuse_where_no_check_runs().map_err(|_| "no check runs on this system")?;
    let binding = resolve_binding(vault, input.project_slug.as_str())?;
    verify_identity(&binding)?;
    let since = ChangedSince {
        path: input.path.as_str(),
        document_commit: input.document_commit.as_ref().map(Text::as_str),
        document_changed_at: input.document_date.as_str(),
    };
    Ok(read_change(
        &vault.to_string_lossy(),
        &binding.granted()?.into_path(),
        since,
    ))
}
