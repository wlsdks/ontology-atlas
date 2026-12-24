use std::time::Duration;

use agent_writes::{
    Arguments, Copies, HostedRequest, HostedVerdict, OpenedFolders, Placed, Review, ToolName,
    TurnRemovals,
};
use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::vault::asked_vault::{AskedVault, VaultRefused};
use crate::vault::reads::Reads;
use crate::vault::{copies_of, opened_project};

/// A name, or a path as long as any system takes one.
const LONGEST_NAME: usize = 8_192;
/// A page a person would read is a hundredth of this; a longer write asks.
const LONGEST_ARGUMENTS: usize = 8 * 1024 * 1024;

pub(crate) struct VaultAgentWrite;

/// What a hosted agent asked, as the session read it. The caller applies nothing on this answer alone:
/// it reads the setting and the undo of its turn once it has it.
#[wire(input)]
pub(crate) struct VaultAgentWriteInput {
    vault_path: AskedVault,
    tool: Option<Text<LONGEST_NAME>>,
    name_is: ToolName,
    tool_kind: Option<Text<LONGEST_NAME>>,
    review: Review,
    path: Option<Text<LONGEST_NAME>>,
    placed: Placed,
    /// The tool's arguments, a JSON object as text.
    arguments: Text<LONGEST_ARGUMENTS>,
    /// The name the session gave the Atlas server; null when it has none.
    atlas_server: Option<Text<LONGEST_NAME>>,
    /// The organization document Atlas's judge found fitting, below the vault.
    organization_fits: Option<Text<LONGEST_NAME>>,
    removals: TurnRemovals,
}

impl Operation for VaultAgentWrite {
    const NAME: &'static str = "vault_agent_write";
    const SUMMARY: &'static str =
        "Whether one read or write an agent asks for in a vault goes without a card.";
}

impl Fetch for VaultAgentWrite {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = VaultAgentWriteInput;
    type Output = HostedVerdict;
    type Failure = VaultRefused;

    fn subject(asked: &VaultAgentWriteInput) -> Option<Subject> {
        Some(asked.vault_path.subject())
    }
}

impl Fetches<VaultAgentWrite> for Reads {
    fn fetch(
        &self,
        asked: VaultAgentWriteInput,
        _: &Budget,
    ) -> Result<HostedVerdict, Halt<VaultRefused>> {
        asked.vault_path.granted().map_err(Halt::Refused)?;
        let Ok(arguments) = serde_json::from_str::<Arguments>(asked.arguments.as_str()) else {
            return Ok(HostedVerdict::Asks);
        };
        let named = asked.vault_path.as_named();
        let opened = OpenedFolders::new(named, opened_project(named).as_deref());
        let request = HostedRequest {
            tool: asked.tool.as_ref().map(Text::as_str),
            name_is: asked.name_is,
            kind: asked.tool_kind.as_ref().map(Text::as_str),
            review: asked.review,
            path: asked.path.as_ref().map(Text::as_str),
            placed: asked.placed,
            arguments: &arguments,
            atlas_server: asked.atlas_server.as_ref().map(Text::as_str),
            organization_fits: asked.organization_fits.as_ref().map(Text::as_str),
            removals: asked.removals,
        };
        Ok(request.verdict(&opened, |file| -> Copies { copies_of(named, &[file]) }))
    }
}

#[cfg(test)]
#[path = "vault_agent_write_tests.rs"]
mod tests;
