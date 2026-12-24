// Git writes stay vault-scoped; bound evidence reads require the recorded source
// binding and its source grant. Network operations run only on request.

pub(crate) mod base_line;
pub(crate) mod briefing;
mod changes;
mod classify;
pub(crate) mod code_sources;
pub(crate) mod commits;
pub(crate) mod document;
pub(crate) mod enclosing;
pub(crate) mod evidence;
mod held_files;
pub(crate) mod history;
pub(crate) mod incoming;
pub(crate) mod kept_dates;
mod own_commit;
pub(crate) mod passages;
pub(crate) mod recheck;
pub(crate) mod releases;
pub(crate) mod remote;
#[cfg(test)]
mod replaced_filter_tests;
mod repo;
mod runner;
pub(crate) mod setup;
pub(crate) mod snapshot;
pub(crate) mod status;
pub(crate) mod summary_freshness;
#[cfg(test)]
pub(crate) mod test_support;
#[cfg(test)]
mod tests;
mod unseen_edits;

pub(crate) use own_commit::{NO_IDENTITY, has_identity};
pub(crate) use repo::{find_repo_root, trusted_root};
#[cfg(unix)]
pub(crate) use runner::CONDITIONAL_SETTINGS;
#[cfg(not(windows))]
pub(crate) use runner::lone_local_git_read;
#[cfg(all(test, unix))]
pub(crate) use runner::stand_in;
pub(crate) use runner::{
    LocalReadFailure, LocalRun, Refusal, filtered_files, git_command, hardened_repository,
    is_refused_by_settings, local_git_read, run_local, run_local_with_input, validate_vault_dir,
};
