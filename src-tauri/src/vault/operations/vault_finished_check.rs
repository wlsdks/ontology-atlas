use atlas_contract::Operation;
use vault_records::finished_check::FinishedCheckRead;

use crate::vault::record_reads::RecordOf;

pub(crate) type VaultFinishedCheck = RecordOf<FinishedCheckRead>;

impl Operation for VaultFinishedCheck {
    const NAME: &'static str = "vault_finished_check";
    const SUMMARY: &'static str = "The last finished map check of a vault.";
}
