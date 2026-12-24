use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};
use vault_records::heartbeat::{HEARTBEAT, HeartbeatRead};

use crate::vault::asked_vault::{AskedVault, VaultRefused};
use crate::vault::reads::Reads;

pub(crate) struct VaultAgentHeartbeat;

#[wire(input)]
pub(crate) struct VaultAgentHeartbeatInput {
    vault_path: AskedVault,
}

/// Why it is not known whether an agent is at work, which is not an idle vault.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HeartbeatFailure {
    Vault(VaultRefused),
    Unreadable,
}

#[lists_codes]
impl FailureCode for HeartbeatFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::Unreadable => "heartbeat-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::Unreadable => FailureClass::Outside,
        }
    }
}

impl Operation for VaultAgentHeartbeat {
    const NAME: &'static str = "vault_agent_heartbeat";
    const SUMMARY: &'static str = "Whether an agent says it is at work in a vault.";
}

impl Fetch for VaultAgentHeartbeat {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = VaultAgentHeartbeatInput;
    type Output = HeartbeatRead;
    type Failure = HeartbeatFailure;

    fn subject(input: &VaultAgentHeartbeatInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<VaultAgentHeartbeat> for Reads {
    fn fetch(
        &self,
        input: VaultAgentHeartbeatInput,
        _budget: &Budget,
    ) -> Result<HeartbeatRead, Halt<HeartbeatFailure>> {
        let vault = input
            .vault_path
            .granted()
            .map_err(|refused| Halt::Refused(HeartbeatFailure::Vault(refused)))?;
        match vault.read_record(HEARTBEAT, |file| HeartbeatRead::read(file)) {
            Ok(read) => Ok(read.unwrap_or(HeartbeatRead::Absent)),
            Err(error) => {
                log::debug!("the agent heartbeat was not read: {error}");
                Err(Halt::Refused(HeartbeatFailure::Unreadable))
            }
        }
    }
}
