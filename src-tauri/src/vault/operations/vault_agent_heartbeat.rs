use atlas_contract::Operation;
use vault_records::heartbeat::HeartbeatRead;

use crate::vault::record_reads::RecordOf;

pub(crate) type VaultAgentHeartbeat = RecordOf<HeartbeatRead>;

impl Operation for VaultAgentHeartbeat {
    const NAME: &'static str = "vault_agent_heartbeat";
    const SUMMARY: &'static str = "Whether an agent says it is at work in a vault.";
}
