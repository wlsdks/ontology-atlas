use atlas_contract::Operation;
use vault_records::ledger::RoundsLedger;

use crate::vault::record_reads::RecordOf;

pub(crate) type VaultRoundsLedger = RecordOf<RoundsLedger>;

impl Operation for VaultRoundsLedger {
    const NAME: &'static str = "vault_rounds_ledger";
    const SUMMARY: &'static str = "What ran in a vault, from its rounds ledger.";
}
