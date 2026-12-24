use act_door::CatalogueBuilder;

use super::reads::Reads;

#[cfg(test)]
mod asked_page_tests;
#[cfg(test)]
mod generated_types_tests;
mod vault_activity_log;
#[cfg(test)]
mod vault_activity_log_tests;
mod vault_sent_log;
#[cfg(test)]
mod vault_sent_log_tests;

use vault_activity_log::VaultActivityLog;
use vault_sent_log::VaultSentLog;

pub(crate) fn register(catalogue: &mut CatalogueBuilder, reads: &Reads) {
    catalogue.fetch::<VaultActivityLog>(reads.clone());
    catalogue.fetch::<VaultSentLog>(reads.clone());
}
