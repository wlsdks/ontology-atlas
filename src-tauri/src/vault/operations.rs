use super::reads::Reads;

#[cfg(test)]
mod asked_page_tests;
#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for Reads;
    fetch vault_activity_log::VaultActivityLog;
    fetch vault_removals_told::VaultRemovalsTold;
    fetch vault_sent_log::VaultSentLog;
}
