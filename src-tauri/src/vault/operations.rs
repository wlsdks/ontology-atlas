use act_door::CatalogueBuilder;

use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
mod vault_activity_log;
#[cfg(test)]
mod vault_activity_log_tests;

use vault_activity_log::VaultActivityLog;

pub(crate) fn register(catalogue: &mut CatalogueBuilder, reads: &Reads) {
    catalogue.fetch::<VaultActivityLog>(reads.clone());
}
