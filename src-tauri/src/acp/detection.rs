pub(crate) mod command_lookup;
pub(crate) mod login_probe;
pub(crate) mod search_path;

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use machine_calls::program_search::joined_without_unjoinable;

use super::install::{cli::managed_cli_bin_dir, node::managed_node_bin_dir};
use super::isolation::{ClaudeFolder, chatted_before, isolation_for};
use super::launch::adapter_bin_name;
use super::registry::{RegistryLaunch, registry};
use command_lookup::{FsProbe, candidate_bin_dirs, resolve_command};
use login_probe::login_probe_args;

#[derive(Debug, Clone, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "independent facts, each read by name on the page"
)]
pub(crate) struct AcpRuntimeStatus {
    pub id: String,
    pub label: String,
    pub description: String,
    pub website: Option<String>,
    pub license: Option<String>,
    pub verified: bool,
    pub icon: Option<String>,
    /// Grayscale when absent.
    pub brand_ink: Option<String>,
    /// `npx` · `uvx` · `binary`
    pub launch_kind: String,
    /// `ready` · `login-needed` · `login-unknown` · `cli-unknown` · `cli-missing` · `node-missing`
    /// · `uvx-missing` · `binary-missing`: each needs a different action.
    /// For `cli-unknown` the work is ours: add the executable to `UNDERLYING_CLI`.
    pub state: String,
    pub cli_path: Option<String>,
    /// The program is the copy Atlas installed into its own folder, which no terminal finds by name.
    pub cli_in_app: bool,
    /// Present means npx is skipped.
    pub adapter_path: Option<String>,
    /// npx branch only.
    pub adapter_package: Option<String>,
    /// Without isolation the user's global settings apply and there is no permission
    /// gate; the UI must say so.
    pub isolated: bool,
    /// The app can install it into its own folder (`INSTALLABLE_CLI`).
    pub installable: bool,
    /// Past chats are here, so a missing sign-in is asked for in the chat and not in the setup.
    pub chatted_before: bool,
}

/// One answer for display and launch, or the UI names one program and runs another.
/// A global adapter beats npx, which is slow on first run.
fn resolve_program(
    launch: &RegistryLaunch,
    dirs: &[PathBuf],
    probe: &FsProbe<'_>,
) -> Option<PathBuf> {
    match launch {
        RegistryLaunch::Npx { package, .. } => adapter_bin_name(package)
            .and_then(|bin| resolve_command(&bin, dirs, probe))
            .or_else(|| resolve_command("npx", dirs, probe)),
        RegistryLaunch::Uvx { .. } => resolve_command("uvx", dirs, probe),
        RegistryLaunch::Binary { command, .. } => resolve_command(command, dirs, probe),
    }
}

fn launcher_missing_state(launch: &RegistryLaunch) -> &'static str {
    match launch {
        RegistryLaunch::Npx { .. } => "node-missing",
        RegistryLaunch::Uvx { .. } => "uvx-missing",
        RegistryLaunch::Binary { .. } => "binary-missing",
    }
}

/// Claude's chats use the sign-in of Atlas's own folder, so the terminal's is no answer for them and
/// is not asked; [`detect_for_app`] asks about that folder.
fn signs_in_for_its_folder(runtime_id: &str) -> bool {
    isolation_for(runtime_id).is_some_and(|spec| !spec.links_terminal_login())
}

/// A missing CLI is reported before a missing launcher: its action is clearer.
pub(crate) fn detect_runtimes(
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    probe: &FsProbe<'_>,
    managed_bin: Option<&Path>,
    managed_node_bin: Option<&Path>,
) -> Vec<AcpRuntimeStatus> {
    let dirs = candidate_bin_dirs(home, path_env, probe, managed_bin, managed_node_bin);
    // The login probe gets the launch PATH, or the wrapper misses node and reads as signed out.
    let child_path = joined_without_unjoinable(dirs.iter())
        .to_string_lossy()
        .to_string();

    registry()
        .iter()
        .map(|agent| {
            let cli = agent
                .cli
                .as_deref()
                .and_then(|name| resolve_command(name, &dirs, probe));
            let program = resolve_program(&agent.launch, &dirs, probe);

            // Only measured executors are asked; not asked means unknown, not signed out.
            let login_question = cli.as_deref().zip(login_probe_args(&agent.id));
            let login_ok = login_question
                .and_then(|(path, args)| (probe.login_ok)(&agent.id, path, args, &child_path));

            let state = if agent.cli.is_some() && cli.is_none() {
                "cli-missing"
            } else if program.is_none() {
                launcher_missing_state(&agent.launch)
            } else if login_ok == Some(false) {
                // Say it before the user opens a conversation and hits `Authentication required`.
                "login-needed"
            } else if signs_in_for_its_folder(&agent.id)
                || login_question.is_some() && login_ok.is_none()
            {
                // Not asked here, or no answer: unknown, not signed out. The tool stays launchable.
                "login-unknown"
            } else if agent.cli.is_none() {
                // We have not recorded which CLI this adapter wraps, so it cannot be verified;
                // it still launches but must not claim ready.
                "cli-unknown"
            } else {
                "ready"
            };

            AcpRuntimeStatus {
                id: agent.id.clone(),
                label: agent.name.clone(),
                description: agent.description.clone(),
                website: agent.website.clone(),
                license: agent.license.clone(),
                verified: agent.verified,
                icon: agent.icon.clone(),
                brand_ink: agent.brand_ink.clone(),
                launch_kind: match agent.launch {
                    RegistryLaunch::Npx { .. } => "npx",
                    RegistryLaunch::Uvx { .. } => "uvx",
                    RegistryLaunch::Binary { .. } => "binary",
                }
                .to_string(),
                state: state.to_string(),
                cli_in_app: cli.as_deref().is_some_and(|path| {
                    [managed_bin, managed_node_bin]
                        .into_iter()
                        .flatten()
                        .any(|folder| path.starts_with(folder))
                }),
                cli_path: cli.map(to_string_lossy),
                adapter_path: program.map(to_string_lossy),
                adapter_package: match &agent.launch {
                    RegistryLaunch::Npx { package, .. } | RegistryLaunch::Uvx { package, .. } => {
                        Some(package.clone())
                    }
                    RegistryLaunch::Binary { .. } => None,
                },
                isolated: isolation_for(&agent.id).is_some(),
                installable: crate::acp::install::cli::installable_package(&agent.id).is_some(),
                chatted_before: false,
            }
        })
        .collect()
}

/// `detect_runtimes` for the app: with the programs Atlas installed, and with Claude signed in or
/// not as a conversation started now would find it. Changes nothing itself; `claude` may
/// refresh its own files when it is asked, which only `asks` allows.
pub(crate) fn detect_for_app(
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    probe: &FsProbe<'_>,
    app_data_dir: Option<&Path>,
    asks: bool,
) -> Vec<AcpRuntimeStatus> {
    let managed_bin = app_data_dir.map(managed_cli_bin_dir);
    let managed_node_bin = app_data_dir.and_then(managed_node_bin_dir);
    let mut runtimes = detect_runtimes(
        home,
        path_env,
        probe,
        managed_bin.as_deref(),
        managed_node_bin.as_deref(),
    );
    let Some(app_data_dir) = app_data_dir.filter(|_| asks) else {
        return runtimes;
    };
    let Some(claude) = runtimes
        .iter_mut()
        .find(|runtime| runtime.id == "claude-acp")
    else {
        return runtimes;
    };
    claude.chatted_before = chatted_before(&claude.id, app_data_dir);
    // Something else is missing first.
    if claude.state != "login-unknown" {
        return runtimes;
    }
    let Some(cli) = claude.cli_path.as_deref().map(Path::new) else {
        return runtimes;
    };
    let dirs = candidate_bin_dirs(
        home,
        path_env,
        probe,
        managed_bin.as_deref(),
        managed_node_bin.as_deref(),
    );
    let child_path = joined_without_unjoinable(dirs.iter());
    let folder = ClaudeFolder {
        cli,
        app_data_dir,
        path_env: &child_path.to_string_lossy(),
    };
    claude.state = match folder.chats_are_signed_in() {
        Some(false) => "login-needed",
        Some(true) => "ready",
        None => "login-unknown",
    }
    .to_string();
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
