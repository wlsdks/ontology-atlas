//! The code folder a `connect_project_source` call means when it names none, settled before the
//! call is judged: the gate, the card and the server then all speak of the same folder.

use std::path::{Path, PathBuf};

use project_source::{BindingsRead, infer_source_folder, read_source_bindings};

use super::{opened_project, vault_root};

/// The project's own binding; with no binding in the map, the project the person opened, else the
/// folder the server would infer. `None` when none of these is certain, so the model must name
/// one: a project that matches no binding may be spelled another way than the map records it, and
/// a binding file that does not read may hold any.
pub(crate) fn folder_to_connect(vault_path: &str, project: Option<&str>) -> Option<String> {
    let vault = vault_root(vault_path).ok()?;
    let bindings = read_source_bindings(&vault);
    match &bindings {
        BindingsRead::Missing => unbound_folder(vault_path, &vault),
        BindingsRead::Ok(all) if all.is_empty() => unbound_folder(vault_path, &vault),
        BindingsRead::Ok(_) => match bindings.bound_to(project?.trim()).as_slice() {
            [only] if Path::new(&only.root_path).is_absolute() => Some(only.root_path.clone()),
            _ => None,
        },
        BindingsRead::UnsafePath | BindingsRead::Malformed | BindingsRead::Newer => None,
    }
}

fn unbound_folder(vault_path: &str, vault: &Path) -> Option<String> {
    opened_project(vault_path).or_else(|| inferred_folder(vault).map(shown))
}

fn inferred_folder(vault: &Path) -> Option<PathBuf> {
    infer_source_folder(vault)
        .map(|found| found.root)
        .filter(|root| crate::vault_root_rejection(root).is_none())
}

fn shown(folder: PathBuf) -> String {
    folder.to_string_lossy().into_owned()
}
