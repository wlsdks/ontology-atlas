//! Remove what Atlas installed: the sign-in Atlas keeps, the Claude Code package in the app's prefix
//! and the Node runtime. Everything lies under the app's data folder or in its own keychain item; a
//! Claude Code the person installed, and its terminal sign-in, are elsewhere and are never touched.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::detection::command_lookup::{FsProbe, candidate_bin_dirs, resolve_command};
use crate::install::node::older::Stays;
use crate::install::{cli, node};
use crate::listed_agents::{Launch, listed_agent, listed_agents};
use crate::not_cleared::Why;

/// Why Node.js, or an older copy of it, stayed.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(
    tag = "because",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum NodeKept {
    AnotherAgent { runtime_id: String },
    InUse,
}

fn left(path: &Path, err: &std::io::Error) -> Why {
    Why::LeftBehind {
        detail: format!("left-behind:{}: {err}", path.display()),
    }
}

/// Deletes the app-owned copies for `runtime_id`, the sign-in first: while that may still be stored,
/// nothing else goes. A part already gone is not an error. Answers why Node.js stayed. The caller holds
/// the runtime's installs, conversations and sign-in.
pub fn remove_setup(
    runtime_id: &str,
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    app_data: &Path,
    probe: &FsProbe<'_>,
    keychain_limit: Duration,
) -> Result<Option<NodeKept>, Why> {
    if !agent_programs::signs_in_atlas(runtime_id) {
        return Err(Why::Unsupported);
    }
    crate::isolation::clear_app_folder(runtime_id, app_data, keychain_limit)?;
    remove_cli(runtime_id, app_data)?;
    let in_use = remove_older_node(app_data)?;
    if let Some(runtime_id) = agent_node_serves(runtime_id, home, path_env, app_data, probe) {
        return Ok(Some(NodeKept::AnotherAgent { runtime_id }));
    }
    if in_use {
        remove_node_except_older(app_data)?;
        return Ok(Some(NodeKept::InUse));
    }
    remove_folder(&node::managed_node_root(app_data))?;
    Ok(None)
}

/// No agent starts from an older copy, so those go even where the Node.js itself stays. Answers
/// whether one stays because a program still runs from it.
fn remove_older_node(app_data: &Path) -> Result<bool, Why> {
    let mut in_use = false;
    for (copy, stays) in node::older::delete_unused(app_data) {
        match stays {
            Stays::InUse => in_use = true,
            Stays::NotDeleted(err) => return Err(left(&copy, &err)),
        }
    }
    Ok(in_use)
}

fn remove_node_except_older(app_data: &Path) -> Result<(), Why> {
    let older = node::older::older_copies(app_data);
    let root = node::managed_node_root(app_data);
    let entries = std::fs::read_dir(&root).map_err(|err| left(&root, &err))?;
    for entry in entries {
        let path = entry.map_err(|err| left(&root, &err))?.path();
        if older.contains(&path) {
            continue;
        }
        if path.is_dir() {
            remove_folder(&path)?;
        } else {
            remove_file(&path)?;
        }
    }
    Ok(())
}

fn remove_cli(runtime_id: &str, app_data: &Path) -> Result<(), Why> {
    let Some(name) = package_name(runtime_id) else {
        return Ok(());
    };
    let prefix = cli::managed_cli_prefix(app_data);
    for modules in module_folders(&prefix) {
        remove_folder(&modules.join(name))?;
    }
    if let Some(bin_name) = listed_agent(runtime_id).and_then(|agent| agent.command()) {
        for dir in [prefix.join("bin"), prefix.clone()] {
            for suffix in ["", ".cmd", ".ps1"] {
                let shim = dir.join(format!("{bin_name}{suffix}"));
                if shim.is_symlink() || shim.is_file() {
                    std::fs::remove_file(&shim).map_err(|err| left(&shim, &err))?;
                }
            }
        }
    }
    if let Some(package) = cli::AgentPackage::of(runtime_id, app_data) {
        for path in package.leftovers() {
            if path.is_dir() {
                remove_folder(&path)?;
            } else {
                remove_file(&path)?;
            }
        }
    }
    if another_package(&prefix, name).is_some() {
        return Ok(());
    }
    remove_folder(&prefix)
}

fn remove_file(file: &Path) -> Result<(), Why> {
    match std::fs::remove_file(file) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(left(file, &err)),
        _ => Ok(()),
    }
}

fn remove_folder(folder: &Path) -> Result<(), Why> {
    match crate::isolation::remove_tree(folder) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(left(folder, &err)),
        _ => Ok(()),
    }
}

/// Another agent that runs on Atlas's Node.js: its package is in Atlas's npm folder, or
/// it starts through npx, its program is here and this computer has no other Node.js. An agent
/// whose program is not known cannot be told to be here, so it does not count.
pub(crate) fn agent_node_serves(
    runtime_id: &str,
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    app_data: &Path,
    probe: &FsProbe<'_>,
) -> Option<String> {
    let prefix = cli::managed_cli_prefix(app_data);
    if let Some(package) = another_package(&prefix, package_name(runtime_id).unwrap_or_default()) {
        let agent = listed_agents()
            .iter()
            .find(|agent| package_name(&agent.id) == Some(package.as_str()));
        return Some(agent.map_or(package, |agent| agent.id.clone()));
    }
    let dirs = candidate_bin_dirs(home, path_env, probe, None, None);
    let found = |name: &str| resolve_command(name, &dirs, probe).is_some();
    if found("node") && found("npx") {
        return None;
    }
    listed_agents()
        .iter()
        .find(|agent| {
            agent.id != runtime_id
                && matches!(agent.launch(), Some(Launch::Npx { .. }))
                && agent.command().is_some_and(found)
        })
        .map(|agent| agent.id.clone())
}

/// The program of an agent that Atlas installed. One the person installed is never this.
#[derive(Debug, PartialEq, Eq)]
pub struct InstalledByAtlas {
    pub command: String,
    /// Its files are in one of these, as the system names them.
    pub folders: Vec<PathBuf>,
}

impl InstalledByAtlas {
    /// `None` where Atlas installed none.
    pub fn find(runtime_id: &str, app_data: &Path) -> Option<Self> {
        let name = package_name(runtime_id)?;
        let packages = module_folders(&cli::managed_cli_prefix(app_data)).map(|one| one.join(name));
        let folders: Vec<_> = packages
            .iter()
            .filter_map(|package| confined_files::real_path(package).ok())
            .collect();
        (!folders.is_empty()).then_some(())?;
        let command = listed_agent(runtime_id)?.command()?.to_owned();
        Some(Self { command, folders })
    }
}

fn package_name(runtime_id: &str) -> Option<&'static str> {
    let package = cli::installable_package(runtime_id)?;
    Some(package.rsplit_once('@').map_or(package, |(name, _)| name))
}

/// Where npm puts global packages below a prefix, on Unix and on Windows.
fn module_folders(prefix: &Path) -> [PathBuf; 2] {
    [
        prefix.join("lib").join("node_modules"),
        prefix.join("node_modules"),
    ]
}

/// A package other than `name` in the prefix; what npm keeps for itself starts with a dot.
fn another_package(prefix: &Path, name: &str) -> Option<String> {
    let entries = |folder: &Path| -> Vec<String> {
        std::fs::read_dir(folder).map_or_default(|entries| {
            entries
                .flatten()
                .map(|entry| entry.file_name().to_string_lossy().into_owned())
                .filter(|entry| !entry.starts_with('.'))
                .collect()
        })
    };
    module_folders(prefix)
        .iter()
        .flat_map(|modules| {
            entries(modules).into_iter().flat_map(|entry| {
                if entry.starts_with('@') {
                    entries(&modules.join(&entry))
                        .iter()
                        .map(|package| format!("{entry}/{package}"))
                        .collect()
                } else {
                    vec![entry]
                }
            })
        })
        .find(|package| package != name)
}
