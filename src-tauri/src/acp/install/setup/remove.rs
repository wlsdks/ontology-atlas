//! Remove what Atlas installed: the sign-in Atlas keeps, the Claude Code package in the app's prefix
//! and the Node runtime. Everything lies under the app's data folder or in its own keychain item; a
//! Claude Code the person installed, and its terminal sign-in, are elsewhere and are never touched.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use crate::acp::detection::command_lookup::{FsProbe, candidate_bin_dirs, resolve_command};
use crate::acp::install::{cli, node};
use crate::acp::isolation::NotRemoved;
use crate::acp::registry::{RegistryLaunch, registry, registry_agent};

/// Why Remove did not finish. The page matches `code`.
#[derive(Debug, serde::Serialize)]
#[serde(tag = "code", rename_all = "camelCase")]
pub(crate) enum RemoveError {
    Unsupported,
    /// An Install of this agent runs.
    Installing,
    /// A conversation works, starts or waits for the person in `folder`. Nothing was deleted.
    Busy {
        folder: String,
    },
    /// What `detail` names, and everything Remove deletes after it, is still on this computer.
    Failed {
        detail: String,
    },
}

impl From<NotRemoved> for RemoveError {
    fn from(kept: NotRemoved) -> Self {
        Self::Failed {
            detail: kept.to_string(),
        }
    }
}

impl RemoveError {
    fn left(path: &Path, err: &std::io::Error) -> Self {
        Self::Failed {
            detail: format!("left-behind:{}: {err}", path.display()),
        }
    }
}

/// Deletes the app-owned copies for `runtime_id`, the sign-in first: while that may still be stored,
/// nothing else goes. A part already gone is not an error.
pub(crate) fn remove_setup(
    runtime_id: &str,
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    app_data: &Path,
    probe: &FsProbe<'_>,
) -> Result<(), RemoveError> {
    if !super::SETS_UP_IN_APP.contains(&runtime_id) {
        return Err(RemoveError::Unsupported);
    }
    crate::acp::isolation::clear_app_folder(runtime_id, app_data)?;
    remove_cli(runtime_id, app_data)?;
    // No agent starts from an older copy, so those go even where the Node.js itself stays.
    if let Some(runs) = node::older::delete_unused(app_data).first() {
        let err = std::io::Error::other("a program still runs from it");
        return Err(RemoveError::left(runs, &err));
    }
    if node_serves_another_agent(runtime_id, home, path_env, app_data, probe) {
        return Ok(());
    }
    remove_folder(&node::managed_node_root(app_data))
}

fn remove_cli(runtime_id: &str, app_data: &Path) -> Result<(), RemoveError> {
    let Some(name) = package_name(runtime_id) else {
        return Ok(());
    };
    let prefix = cli::managed_cli_prefix(app_data);
    for modules in module_folders(&prefix) {
        remove_folder(&modules.join(name))?;
    }
    if let Some(bin_name) = registry_agent(runtime_id).and_then(|agent| agent.cli.as_deref()) {
        for dir in [prefix.join("bin"), prefix.clone()] {
            for suffix in ["", ".cmd", ".ps1"] {
                let shim = dir.join(format!("{bin_name}{suffix}"));
                if shim.is_symlink() || shim.is_file() {
                    std::fs::remove_file(&shim).map_err(|err| RemoveError::left(&shim, &err))?;
                }
            }
        }
    }
    if holds_another_package(&prefix, name) {
        return Ok(());
    }
    remove_folder(&prefix)
}

fn remove_folder(folder: &Path) -> Result<(), RemoveError> {
    match std::fs::remove_dir_all(folder) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => {
            Err(RemoveError::left(folder, &err))
        }
        _ => Ok(()),
    }
}

/// Whether Atlas's Node.js is what another agent runs on: its package is in Atlas's npm folder, or
/// it starts through npx, its program is here and this computer has no other Node.js. An agent
/// whose program is not known cannot be told to be here, so it does not count.
pub(crate) fn node_serves_another_agent(
    runtime_id: &str,
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    app_data: &Path,
    probe: &FsProbe<'_>,
) -> bool {
    let prefix = cli::managed_cli_prefix(app_data);
    if holds_another_package(&prefix, package_name(runtime_id).unwrap_or_default()) {
        return true;
    }
    let dirs = candidate_bin_dirs(home, path_env, probe, None, None);
    let found = |name: &str| resolve_command(name, &dirs, probe).is_some();
    if found("node") && found("npx") {
        return false;
    }
    registry().iter().any(|agent| {
        agent.id != runtime_id
            && matches!(agent.launch, RegistryLaunch::Npx { .. })
            && agent.cli.as_deref().is_some_and(found)
    })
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

/// A package other than `name` is in the prefix; what npm keeps for itself starts with a dot.
fn holds_another_package(prefix: &Path, name: &str) -> bool {
    let entries = |folder: &Path| -> Vec<String> {
        std::fs::read_dir(folder).map_or_default(|entries| {
            entries
                .flatten()
                .map(|entry| entry.file_name().to_string_lossy().into_owned())
                .filter(|entry| !entry.starts_with('.'))
                .collect()
        })
    };
    module_folders(prefix).iter().any(|modules| {
        entries(modules).iter().any(|entry| {
            if entry.starts_with('@') {
                entries(&modules.join(entry))
                    .iter()
                    .any(|package| format!("{entry}/{package}") != name)
            } else {
                entry != name
            }
        })
    })
}
