use atlas_contract::Operation;
use vault_records::activity::ActivityLog;

use crate::vault::record_reads::RecordOf;

pub(crate) type VaultActivityLog = RecordOf<ActivityLog>;

impl Operation for VaultActivityLog {
    const NAME: &'static str = "vault_activity_log";
    const SUMMARY: &'static str = "What agents wrote in a vault, from its activity log.";
}

#[cfg(test)]
#[path = "vault_activity_log_tests.rs"]
mod tests;
