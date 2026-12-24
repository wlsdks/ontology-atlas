use atlas_contract::Operation;
use vault_records::agent_work::AgentWork;

use crate::vault::record_reads::RecordOf;

pub(crate) type VaultAgentWork = RecordOf<AgentWork>;

impl Operation for VaultAgentWork {
    const NAME: &'static str = "vault_agent_work";
    const SUMMARY: &'static str = "The writes agents in the app asked for in a vault.";
}
