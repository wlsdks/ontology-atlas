//! Remove what Atlas installed: the Node runtime, the Claude Code package in the app's prefix, and
//! the app folder's sign-in. Everything lies under the app's data folder; a Claude Code the person
//! installed, and its terminal sign-in, are elsewhere and are never touched.

use std::path::Path;

use crate::acp::install::{cli, node};

/// Deletes the app-owned copies for `runtime_id`. A part already gone is not an error.
pub(crate) fn remove_setup(runtime_id: &str, app_data: &Path) -> Result<(), String> {
    if !super::SETS_UP_IN_APP.contains(&runtime_id) {
        return Err("unsupported".to_string());
    }
    let gone = |result: std::io::Result<()>| match result {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("remove-failed:{err}")),
    };

    gone(std::fs::remove_dir_all(node::managed_node_root(app_data)))?;

    if let Some(package) = cli::installable_package(runtime_id) {
        let name = package.rsplit_once('@').map_or(package, |(name, _)| name);
        let prefix = cli::managed_cli_prefix(app_data);
        for modules in [
            prefix.join("lib").join("node_modules"),
            prefix.join("node_modules"),
        ] {
            gone(std::fs::remove_dir_all(modules.join(name)))?;
        }
        let bin_name = crate::acp::registry::registry_agent(runtime_id)
            .and_then(|agent| agent.cli.clone())
            .unwrap_or_default();
        if !bin_name.is_empty() {
            for dir in [prefix.join("bin"), prefix.clone()] {
                for suffix in ["", ".cmd", ".ps1"] {
                    let shim = dir.join(format!("{bin_name}{suffix}"));
                    if shim.is_symlink() || shim.is_file() {
                        gone(std::fs::remove_file(&shim))?;
                    }
                }
            }
        }
        if holds_no_package(&prefix) {
            gone(std::fs::remove_dir_all(&prefix))?;
        }
    }

    // The same deletion as Reconnect, without preparing the folder again.
    if crate::acp::isolation::isolation_for(runtime_id).is_some() {
        let dir = app_data.join("agent-config").join(runtime_id);
        crate::acp::isolation::remove_shadow_credentials(&dir);
        gone(std::fs::remove_dir_all(&dir))?;
    }
    Ok(())
}

/// No package is left in the prefix, so the folder is only what npm made around them.
fn holds_no_package(prefix: &Path) -> bool {
    let packages = |modules: &Path| {
        std::fs::read_dir(modules)
            .map(|entries| {
                entries.flatten().any(|entry| {
                    let name = entry.file_name();
                    let name = name.to_string_lossy();
                    if name.starts_with('.') {
                        return false;
                    }
                    // A scope folder counts only when it holds a package.
                    !name.starts_with('@')
                        || std::fs::read_dir(entry.path())
                            .is_ok_and(|mut inner| inner.next().is_some())
                })
            })
            .unwrap_or(false)
    };
    !packages(&prefix.join("lib").join("node_modules")) && !packages(&prefix.join("node_modules"))
}
