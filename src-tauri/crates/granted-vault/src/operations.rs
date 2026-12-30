use super::reads::Reads;

#[cfg(test)]
mod asked_page_tests;
#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod vault_records_tests;

act_door::operations! {
    pub register for Reads;
    fetch vault_activity_log::VaultActivityLog;
    fetch vault_agent_heartbeat::VaultAgentHeartbeat;
    fetch vault_agent_work::VaultAgentWork;
    fetch vault_analyses::VaultAnalyses;
    query vault_answered_text::VaultAnsweredText;
    fetch vault_collections::VaultCollections;
    fetch vault_connectors::VaultConnectors;
    fetch vault_finished_check::VaultFinishedCheck;
    fetch vault_open_lines::VaultOpenLines;
    fetch vault_rounds_ledger::VaultRoundsLedger;
    fetch vault_recent_projects::VaultRecentProjects;
    fetch vault_removals_told::VaultRemovalsTold;
    fetch vault_sent_log::VaultSentLog;
    fetch vault_settled_answers::VaultSettledAnswers;
}
