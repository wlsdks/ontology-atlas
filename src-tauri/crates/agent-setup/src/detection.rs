pub mod command_lookup;
pub mod search_path;

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use machine_calls::program_search::{Disk, program_folders, real_disk};

use super::install::setup::ProgramSearch;
use super::install::{cli::managed_cli_bin_dir, node::managed_node_bin_dir};
use super::isolation::chatted_before;
use super::listed_agents::{Launch, listed_agents, program_of_package};
use command_lookup::{candidate_bin_dirs, resolve_command};

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "independent facts, each read by name on the page"
)]
pub struct AgentRuntimeStatus {
    pub id: String,
    pub label: String,
    pub description: String,
    pub website: Option<String>,
    pub license: Option<String>,
    pub verified: bool,
    pub icon: Option<String>,
    /// Grayscale when absent.
    pub brand_ink: Option<String>,
    /// `ready` · `login-unknown` · `cli-unknown` · `cli-missing` · `node-missing`
    /// · `uvx-missing` · `binary-missing`: each needs a different action.
    /// For `cli-unknown` the work is ours: add its command to `listed-agents.json`.
    pub state: String,
    pub cli_path: Option<String>,
    /// The program is the copy Atlas installed into its own folder, which no terminal finds by name.
    pub cli_in_app: bool,
    /// The app can install it into its own folder (`INSTALLABLE_CLI`).
    pub installable: bool,
    /// Past chats are here, so a missing sign-in is asked for in the chat and not in the setup.
    pub chatted_before: bool,
}

/// What starts the agent. A package installed globally beats npx, which is slow on first run.
fn resolve_program(launch: &Launch, dirs: &[PathBuf], disk: &Disk<'_>) -> Option<PathBuf> {
    match launch {
        Launch::Npx { package } => program_of_package(package)
            .and_then(|bin| resolve_command(bin, dirs, disk))
            .or_else(|| resolve_command("npx", dirs, disk)),
        Launch::Uvx => resolve_command("uvx", dirs, disk),
        Launch::Binary { command } => resolve_command(command, dirs, disk),
    }
}

fn launcher_missing_state(launch: &Launch) -> &'static str {
    match launch {
        Launch::Npx { .. } => "node-missing",
        Launch::Uvx => "uvx-missing",
        Launch::Binary { .. } => "binary-missing",
    }
}

/// A missing CLI is reported before a missing launcher: its action is clearer.
pub(crate) fn detect_runtimes(
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    disk: &Disk<'_>,
    managed_bin: Option<&Path>,
    managed_node_bin: Option<&Path>,
) -> Vec<AgentRuntimeStatus> {
    let dirs = candidate_bin_dirs(home, path_env, disk, managed_bin, managed_node_bin);

    listed_agents()
        .iter()
        .filter_map(|agent| Some((agent, agent.launch()?)))
        .map(|(agent, launch)| {
            let cli = agent
                .command()
                .and_then(|name| resolve_command(name, &dirs, disk));
            let program = resolve_program(&launch, &dirs, disk);

            let state = if agent.command().is_some() && cli.is_none() {
                "cli-missing"
            } else if program.is_none() {
                launcher_missing_state(&launch)
            } else if agent_programs::program_of(&agent.id).is_some() {
                // The page asks the person's own terminal; not asked is unknown, not signed out.
                "login-unknown"
            } else if agent.command().is_none() {
                // We have not recorded which CLI this row wraps, so it cannot be verified.
                "cli-unknown"
            } else {
                "ready"
            };

            AgentRuntimeStatus {
                id: agent.id.clone(),
                label: agent.name.clone(),
                description: agent.description.clone(),
                website: agent.website.clone(),
                license: agent.license.clone(),
                verified: agent.verified,
                icon: agent.icon.clone(),
                brand_ink: agent.brand_ink.clone(),
                state: state.to_string(),
                cli_in_app: cli.as_deref().is_some_and(|path| {
                    [managed_bin, managed_node_bin]
                        .into_iter()
                        .flatten()
                        .any(|folder| path.starts_with(folder))
                }),
                cli_path: cli.map(to_string_lossy),
                installable: crate::install::cli::installable_package(&agent.id).is_some(),
                chatted_before: false,
            }
        })
        .collect()
}

/// Tells of a command whether this computer has the person's own program of that name, by its file alone: nothing
/// is run. Their shell, which may look elsewhere, has the last word as it starts one.
pub fn programs_of_the_person() -> impl Fn(&str) -> bool {
    let (is_executable, list_dir, read_text) = real_disk();
    let home = machine_calls::home::home_folder();
    let path_env = std::env::var_os("PATH");
    let mut folders = program_folders(
        home.as_deref(),
        path_env.as_deref(),
        &Disk {
            is_executable: &is_executable,
            list_dir: &list_dir,
            read_text: &read_text,
        },
    );
    // Where OpenCode's own script puts it.
    folders.extend(home.map(|home| home.join(".opencode/bin")));
    move |command| {
        let disk = Disk {
            is_executable: &is_executable,
            list_dir: &list_dir,
            read_text: &read_text,
        };
        resolve_command(command, &folders, &disk).is_some()
    }
}

/// `detect_runtimes` for the app: with the programs Atlas installed, and, when `looks_for_chats`, with
/// whether Atlas held a chat with Claude before.
pub(crate) fn detect_for_app(
    search: &ProgramSearch<'_>,
    looks_for_chats: bool,
) -> Vec<AgentRuntimeStatus> {
    let mut runtimes = detect_runtimes(
        search.home,
        search.path_env,
        search.disk,
        Some(&managed_cli_bin_dir(search.app_data)),
        managed_node_bin_dir(search.app_data).as_deref(),
    );
    if !looks_for_chats {
        return runtimes;
    }
    let claude = runtimes
        .iter_mut()
        .find(|runtime| runtime.id == "claude-acp");
    if let Some(claude) = claude {
        claude.chatted_before = chatted_before(&claude.id, search.app_data);
    }
    runtimes
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "passed to `map` or `map_err` as a function, which hands over its argument"
)]
fn to_string_lossy(path: PathBuf) -> String {
    path.to_string_lossy().to_string()
}

#[cfg(test)]
mod tests;
