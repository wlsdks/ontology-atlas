//! The code folder a `connect_project_source` call means when it names none, settled before the
//! call is judged: the gate, the card and the server then all speak of the same folder.

use std::path::{Path, PathBuf};

use project_source::{BindingsRead, infer_source_folder, read_source_bindings};

use super::code_reach::leads_to;
use super::vault_root;
use granted_vault::{may_look_at, opened_project};

/// The project's own binding; with no binding in the map, the project the person opened, else the
/// folder the server would infer. `None` when none of these is certain, so the model must name
/// one: a project that matches no binding may be spelled another way than the map records it, a
/// binding file that does not read may hold any, and a bound folder that is not there may have
/// moved or be on a disk that is not plugged in.
pub(crate) fn folder_to_connect(vault_path: &str, project: Option<&str>) -> Option<String> {
    let vault = vault_root(vault_path).ok()?;
    let bindings = read_source_bindings(&vault);
    match &bindings {
        BindingsRead::Missing => unbound_folder(vault_path, &vault),
        BindingsRead::Ok(all) if all.is_empty() => unbound_folder(vault_path, &vault),
        BindingsRead::Ok(_) => match bindings.bound_to(project?.trim()).as_slice() {
            [only] if is_there(Path::new(&only.root_path)) => {
                Some(as_the_page_spells_it(vault_path, &only.root_path))
            }
            _ => None,
        },
        BindingsRead::UnsafePath | BindingsRead::Malformed | BindingsRead::Newer => None,
    }
}

/// A binding of the opened project takes the spelling that project is known by.
fn as_the_page_spells_it(vault_path: &str, bound: &str) -> String {
    opened_project(vault_path)
        .filter(|project| leads_to(Path::new(bound), Path::new(project)))
        .unwrap_or_else(|| bound.to_string())
}

fn unbound_folder(vault_path: &str, vault: &Path) -> Option<String> {
    opened_project(vault_path)
        .or_else(|| inferred_folder(vault).map(|folder| folder.to_string_lossy().into_owned()))
}

fn inferred_folder(vault: &Path) -> Option<PathBuf> {
    infer_source_folder(vault)
        .map(|found| found.root)
        .filter(|root| granted_vault::vault_root_rejection(root).is_none())
}

fn is_there(folder: &Path) -> bool {
    may_look_at(folder) && folder.exists()
}
