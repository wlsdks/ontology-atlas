//! What a folder a person picked is before it is opened, and the folders in it that hold its work.

use confined_files::VaultRoot;
use folder_answers::listed_folder::FOLDER_UNREADABLE;
use folder_answers::picked_folder::{self, PickedFolder};
use folder_answers::project_outline::{self, OutlineOf, ProjectOutline};

use super::pool::{Pool, run_on};
use crate::vault::scope::{canonical_root, canonical_source_root};

/// Fails with `vault-root-not-granted` for a folder the person gave no access to, or
/// `folder-unreadable`.
#[tauri::command]
pub(crate) async fn read_picked_folder(root_path: String) -> Result<PickedFolder, String> {
    let read = move || {
        let root = VaultRoot::open(&canonical_root(&root_path)?)
            .map_err(|_| FOLDER_UNREADABLE.to_string())?;
        Ok(picked_folder::read_picked_folder(&root))
    };
    run_on(Pool::Read, move || Ok(read())).await?
}

/// Fails with `source-root-not-granted` for a project the person gave no access to, or
/// `folder-unreadable`. The map it draws around stands in the project, not above it, so it is asked
/// as source.
#[tauri::command]
pub(crate) async fn read_project_outline(
    root_path: String,
    of: OutlineOf,
) -> Result<ProjectOutline, String> {
    run_on(Pool::Read, move || Ok(outline_of(&root_path, of))).await?
}

fn outline_of(root_path: &str, of: OutlineOf) -> Result<ProjectOutline, String> {
    let root = VaultRoot::open(&canonical_source_root(root_path)?)
        .map_err(|_| FOLDER_UNREADABLE.to_string())?;
    Ok(project_outline::read_project_outline(&root, of))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::grants::EnforcedScope;

    #[test]
    fn a_project_is_not_listed_for_its_map_alone() {
        let base = crate::test_folder::TestFolder::plain("outline-grant");
        let (map, code) = (base.join("shop/atlas"), base.join("shop/src"));
        for folder in [&map, &code] {
            std::fs::create_dir_all(folder).unwrap();
        }
        std::fs::write(code.join("pay.ts"), "").unwrap();
        let project = base.join("shop");
        let listed = || outline_of(&project.to_string_lossy(), OutlineOf::Source);

        let map_only = EnforcedScope::granting(&[map]);
        assert_eq!(listed().unwrap_err(), "source-root-not-granted");
        drop(map_only);

        let _whole = EnforcedScope::granting(std::slice::from_ref(&project));
        let paths: Vec<_> = listed()
            .unwrap()
            .folders
            .into_iter()
            .map(|f| f.path)
            .collect();
        assert_eq!(paths, ["src"]);
    }
}
