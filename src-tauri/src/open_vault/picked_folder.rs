//! What a folder a person picked is before it is opened, and the folders in it that hold its work.

use std::path::Path;

use confined_files::VaultRoot;
use folder_answers::listed_folder::FOLDER_UNREADABLE;
use folder_answers::picked_folder::{self, PickedFolder};
use folder_answers::project_outline::{self, OutlineOf, ProjectOutline};
use serde::Serialize;

use super::pool::{Pool, run_on};
use crate::vault::opened_project::opened_project;
use crate::vault::scope::{canonical_root, canonical_source_root};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenedFolder {
    #[serde(flatten)]
    picked: PickedFolder,
    /// The project the map stands in, when the person opened that project too; `null` when only
    /// the map was opened, whatever its folder is called.
    project_root: Option<String>,
}

/// Fails with `vault-root-not-granted` for a folder the person gave no access to, or
/// `folder-unreadable`.
#[tauri::command]
pub(crate) async fn read_picked_folder(root_path: String) -> Result<OpenedFolder, String> {
    run_on(Pool::Read, move || Ok(opened_folder(&root_path))).await?
}

fn opened_folder(root_path: &str) -> Result<OpenedFolder, String> {
    let root =
        VaultRoot::open(&canonical_root(root_path)?).map_err(|_| FOLDER_UNREADABLE.to_string())?;
    let picked = picked_folder::read_picked_folder(&root);
    let picked_as = Path::new(root_path);
    let opens = match picked.map.as_deref() {
        Some(map) if !map.is_empty() => picked_as.join(map),
        _ => picked_as.to_path_buf(),
    };
    let project_root = opened_project(&opens.to_string_lossy());
    Ok(OpenedFolder {
        picked,
        project_root,
    })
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
    fn the_folder_around_a_map_is_its_project_only_when_it_was_opened() {
        let base = crate::test_folder::TestFolder::plain("picked-project");
        let project = base.join("shop");
        let map = project.join("atlas");
        std::fs::create_dir_all(&map).unwrap();
        let project_of =
            |path: &std::path::Path| opened_folder(&path.to_string_lossy()).unwrap().project_root;
        let named = Some(project.to_string_lossy().into_owned());

        let whole = EnforcedScope::granting(std::slice::from_ref(&project));
        assert_eq!(project_of(&map), named, "the empty map Create opens");
        let note = "---\nkind: project\ntitle: Shop\n---\n";
        std::fs::write(map.join("shop.md"), note).unwrap();
        assert_eq!(project_of(&map), named);
        assert_eq!(project_of(&project), named, "the map inside is what opens");
        drop(whole);

        #[cfg(unix)]
        {
            let linked = base.join("linked");
            std::os::unix::fs::symlink(&project, &linked).unwrap();
            let _whole = EnforcedScope::granting(std::slice::from_ref(&project));
            let spelled = Some(linked.to_string_lossy().into_owned());
            assert_eq!(project_of(&linked), spelled, "as the page spells it");
        }

        let _map_only = EnforcedScope::granting(std::slice::from_ref(&map));
        assert_eq!(project_of(&map), None);
    }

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
