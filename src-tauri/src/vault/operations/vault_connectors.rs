use atlas_contract::Operation;
use vault_records::connectors::ConnectorsFile;

use crate::vault::record_reads::RecordOf;

pub(crate) type VaultConnectors = RecordOf<ConnectorsFile>;

impl Operation for VaultConnectors {
    const NAME: &'static str = "vault_connectors";
    const SUMMARY: &'static str = "The MCP servers a person attached to the agents of a vault.";
}
