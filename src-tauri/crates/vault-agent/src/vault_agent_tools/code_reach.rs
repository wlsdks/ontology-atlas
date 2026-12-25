//! Whether this conversation's server can read the code a map describes, for Build from code. The
//! page cannot tell from the paths: the server reads the project the person opened, else the
//! repository Git finds from the map, which may be the map's own.

use std::path::Path;

use project_source::{BindingsRead, StoredBinding, read_source_bindings};
use serde::Serialize;

use super::vault_root;
use granted_vault::blocking::run_blocking;
use granted_vault::{may_look_at, opened_project};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum ConnectedCode {
    /// The server reads the project the person opened, or a folder they connected.
    Connected,
    /// Code is connected where the server does not look.
    OutOfReach,
    /// No code is connected.
    None,
    /// The map's record of its code cannot be read.
    Unknown,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct CodeReach {
    /// The project this map stands in, when the person opened that project too.
    project_root: Option<String>,
    pub(super) code: ConnectedCode,
    /// When any agent last finalized the map; `null` when none did, or the record does not read.
    pub(super) finalized_at: Option<String>,
}

/// Fails with `vault-root-not-granted` for a folder the person gave no access to, or
/// `vault-path-unresolvable`.
#[tauri::command]
pub async fn read_code_reach(root_path: String) -> Result<CodeReach, String> {
    run_blocking(move || code_reach(&root_path)).await
}

pub(super) fn code_reach(vault_path: &str) -> Result<CodeReach, String> {
    let vault = vault_root(vault_path)?;
    let project_root = opened_project(vault_path);
    let code = if project_root.is_some() {
        ConnectedCode::Connected
    } else {
        reach_of_bindings(&vault)
    };
    Ok(CodeReach {
        project_root,
        code,
        finalized_at: project_meaning::last_finalized_at(&vault),
    })
}

fn reach_of_bindings(vault: &Path) -> ConnectedCode {
    match read_source_bindings(vault) {
        BindingsRead::Missing => ConnectedCode::None,
        BindingsRead::Ok(bindings) if bindings.is_empty() => ConnectedCode::None,
        BindingsRead::Ok(bindings) if stands_in_one(vault, &bindings) => ConnectedCode::Connected,
        BindingsRead::Ok(_) => ConnectedCode::OutOfReach,
        BindingsRead::UnsafePath | BindingsRead::Malformed | BindingsRead::Newer => {
            ConnectedCode::Unknown
        }
    }
}

/// Whether the repository Git finds from the map is one of the folders it is bound to.
fn stands_in_one(vault: &Path, bindings: &[StoredBinding]) -> bool {
    let Ok(Some(repository)) = git_calls::repo::find_repo_root(vault) else {
        return false;
    };
    bindings
        .iter()
        .any(|binding| leads_to(Path::new(&binding.root_path), &repository))
}

/// Whether a path the map's own file names is `folder`, by another spelling too.
pub(super) fn leads_to(named: &Path, folder: &Path) -> bool {
    may_look_at(named) && confined_files::is_same_folder(named, folder)
}
