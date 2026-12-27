//! What Atlas installed or keeps for an agent, which the Agents page offers to remove, and the installs
//! that run now. Conditions: `.claude/rules/surfaces.md` › "Installing an agent tool for the user",
//! decisions (88) for the CLI and (89) for Node.

pub mod commands;
pub mod jobs;
pub mod remove;

use std::ffi::OsStr;
use std::path::Path;

use machine_calls::program_search::{Disk, real_disk};

use crate::detection::command_lookup::{candidate_bin_dirs, resolve_command};
use crate::install::answers::AgentPrograms;
use crate::install::{cli, node};
use crate::isolation::KeptSignIn;

/// Where this computer's programs are looked for. Tests put folders of their own in every part.
pub(crate) struct ProgramSearch<'a> {
    pub home: Option<&'a Path>,
    pub path_env: Option<&'a OsStr>,
    pub app_data: &'a Path,
    pub disk: &'a Disk<'a>,
}

/// The search as this computer is now, in which only a program that answers counts.
pub(crate) fn with_programs_here<T>(
    app_data: &Path,
    look: impl FnOnce(&ProgramSearch<'_>) -> T,
) -> T {
    let (_, list_dir, read_text) = real_disk();
    let (home, path_env) = (machine_calls::home::home_folder(), std::env::var_os("PATH"));
    let programs = AgentPrograms::new(home.as_deref(), path_env.as_deref(), Some(app_data));
    look(&ProgramSearch {
        home: home.as_deref(),
        path_env: path_env.as_deref(),
        app_data,
        disk: &Disk {
            is_executable: &|path: &Path| programs.count(path),
            list_dir: &list_dir,
            read_text: &read_text,
        },
    })
}

/// What the page says is on this computer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Facts {
    pub program: bool,
    /// Remove has something to delete, a file an earlier press left behind included.
    pub atlas_installed: bool,
    pub removes: Removes,
}

/// What Remove would take now, so the page names only that.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Removes {
    pub program: bool,
    pub node: bool,
    pub sign_in: KeptSignIn,
}

/// Starts no agent and changes nothing. `None` for an agent whose sign-in was never Atlas's.
pub(crate) fn facts(runtime_id: &str, search: &ProgramSearch<'_>) -> Option<Facts> {
    let program = agent_programs::program_of(runtime_id)
        .filter(|_| crate::isolation::atlas_kept_a_sign_in(runtime_id))?;
    let app_data = search.app_data;
    let dirs = candidate_bin_dirs(
        search.home,
        search.path_env,
        search.disk,
        Some(&cli::managed_cli_bin_dir(app_data)),
        node::managed_node_bin_dir(app_data).as_deref(),
    );
    let kept = crate::isolation::kept_for(runtime_id, app_data);
    let removes = Removes {
        program: cli::AgentPackage::of(runtime_id, app_data).is_some_and(|own| own.is_here()),
        node: !node::older::older_copies(app_data).is_empty()
            || node::managed_node_root(app_data).exists()
                && remove::agent_node_serves(runtime_id, search).is_none(),
        sign_in: kept.sign_in,
    };
    Some(Facts {
        program: resolve_command(program.command, &dirs, search.disk).is_some(),
        atlas_installed: removes.program || removes.node || kept.removable,
        removes,
    })
}

#[cfg(test)]
mod tests;
