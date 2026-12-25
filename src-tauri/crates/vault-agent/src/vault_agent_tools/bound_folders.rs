//! The folders a map's binding file names. Anyone may have written that file, and a few calls read
//! those folders without naming one, so no gate sees the path: they are checked here instead.

use std::path::Path;

use project_source::{BindingsRead, read_source_bindings};
use serde_json::Value;

/// The operations of `query_ontology` whose answer judges a project against its bound folder.
const JUDGED_AGAINST_CODE: [&str; 3] = ["agent_brief", "health", "workspace_brief"];

/// Whether the call would read a folder the map names and the person never opened.
pub(super) fn reads_unopened_folder(vault: &Path, name: &str, arguments: &Value) -> bool {
    reads_bound_folders(name, arguments)
        && match read_source_bindings(vault) {
            BindingsRead::Ok(bindings) => bindings
                .iter()
                .any(|binding| !is_opened(vault, Path::new(&binding.root_path))),
            // The server takes no folder from a file it cannot read.
            BindingsRead::Missing
            | BindingsRead::UnsafePath
            | BindingsRead::Malformed
            | BindingsRead::Newer => false,
        }
}

fn reads_bound_folders(name: &str, arguments: &Value) -> bool {
    match name {
        "finalize_project_meaning" => true,
        "query_ontology" => arguments
            .get("operation")
            .and_then(Value::as_str)
            .is_some_and(|operation| JUDGED_AGAINST_CODE.contains(&operation)),
        _ => false,
    }
}

/// A folder that is not there, moved or deleted since it was connected, has nothing in it to read.
fn is_opened(vault: &Path, folder: &Path) -> bool {
    if !granted_vault::may_look_at(folder) {
        return false;
    }
    let Ok(resolved) = confined_files::verbatim::canonicalize(folder) else {
        return true;
    };
    granted_vault::is_source_granted(&resolved)
        || matches!(git_calls::repo::find_repo_root(vault), Ok(Some(root)) if root == resolved)
}
