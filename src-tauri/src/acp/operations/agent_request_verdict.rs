use std::time::Duration;

use agent_writes::{
    Arguments, HostedRequest, HostedVerdict, OpenedFolders, PlainCommand, Review, ToolName,
    TurnRemovals, first_path,
};
use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};

use crate::acp::session::hosted_agents::HostedAgents;
use crate::vault::asked_vault::{AskedVault, VaultRefused};
use crate::vault::{copies_of, opened_project};

/// A name, or a path as long as any system takes one.
const LONGEST_NAME: usize = 8_192;
/// A page a person would read is a hundredth of this; a longer write asks.
const LONGEST_ARGUMENTS: usize = 8 * 1024 * 1024;
/// More files than one edit names; a longer list asks.
const MOST_LISTED: usize = 256;

pub(crate) struct AgentRequestVerdict;

/// What a hosted agent asked, as the conversation read it. Where its files lie is read here, from the
/// session, and is no part of the question. The caller applies nothing on this answer alone: it reads
/// the setting and the undo of its turn once it has it.
#[wire(input)]
pub(crate) struct AgentRequestVerdictInput {
    session_id: Text<LONGEST_NAME>,
    /// The vault of the conversation, as it was opened.
    vault_path: AskedVault,
    tool: Option<Text<LONGEST_NAME>>,
    name_is: ToolName,
    tool_kind: Option<Text<LONGEST_NAME>>,
    review: Review,
    /// The files the request lists beside its arguments.
    listed: List<Text<LONGEST_NAME>, MOST_LISTED>,
    /// The tool's arguments, a JSON object as text.
    arguments: Text<LONGEST_ARGUMENTS>,
    /// The name the session gave the Atlas server; null when it has none.
    atlas_server: Option<Text<LONGEST_NAME>>,
    /// The organization document Atlas's judge found fitting, below the vault.
    organization_fits: Option<Text<LONGEST_NAME>>,
    removals: TurnRemovals,
}

impl Operation for AgentRequestVerdict {
    const NAME: &'static str = "agent_request_verdict";
    const SUMMARY: &'static str =
        "Whether what a hosted agent asks before a tool call goes without a card.";
}

impl Fetch for AgentRequestVerdict {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = AgentRequestVerdictInput;
    type Output = HostedVerdict;
    type Failure = VaultRefused;

    fn subject(asked: &AgentRequestVerdictInput) -> Option<Subject> {
        Some(asked.vault_path.subject())
    }
}

impl Fetches<AgentRequestVerdict> for HostedAgents {
    fn fetch(
        &self,
        asked: AgentRequestVerdictInput,
        _: &Budget,
    ) -> Result<HostedVerdict, Halt<VaultRefused>> {
        let Ok(arguments) = serde_json::from_str::<Arguments>(asked.arguments.as_str()) else {
            return Ok(HostedVerdict::Asks);
        };
        let kind = asked.tool_kind.as_ref().map(Text::as_str);
        let path = first_path(&arguments);
        let session = asked.session_id.as_str();
        let placed = match PlainCommand::of(kind, &arguments) {
            Some(command) => self.places_command(session, command),
            None => self.places(session, path),
        };
        let listed: Vec<&str> = asked.listed.as_slice().iter().map(Text::as_str).collect();
        let request = HostedRequest {
            tool: asked.tool.as_ref().map(Text::as_str),
            name_is: asked.name_is,
            kind,
            review: asked.review,
            path,
            listed: &listed,
            placed,
            arguments: &arguments,
            atlas_server: asked.atlas_server.as_ref().map(Text::as_str),
            organization_fits: asked.organization_fits.as_ref().map(Text::as_str),
            removals: asked.removals,
        };
        // A fix works in a folder nobody opened, so the vault is looked at for a write alone.
        if let Some(verdict) = request.goes_by_its_place() {
            return Ok(verdict);
        }
        let vault = asked.vault_path.granted().map_err(Halt::Refused)?;
        if !self.runs_in(session, &vault) {
            return Ok(HostedVerdict::Asks);
        }
        let named = asked.vault_path.as_named();
        let opened = OpenedFolders::new(named, opened_project(named).as_deref());
        Ok(request.write_verdict(&opened, |file| copies_of(named, &[file])))
    }
}

#[cfg(test)]
#[path = "agent_request_verdict_tests.rs"]
mod tests;
