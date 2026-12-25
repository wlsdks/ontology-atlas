//! What the app alone asks as it starts and ends. The structure rules leave it to `lib.rs` (T24), as
//! one of its names grants a folder no person picked.

use std::path::{Path, PathBuf};

use super::grants::{self, GrantRecords, RepositoryOf};
use super::location::default_vault_parent_dir;
use super::{file_manager, last_place, merged_looks, undo_store};

pub(crate) use super::file_manager::FileManager;
pub(crate) use super::grants::grant_launch_vault_root;
pub(crate) use super::index::KeptOfFolders;
pub(crate) use super::vectors::stop_all_on_exit;

/// Reads the person's grants from `app_data` and grants the app's own folder of vaults. Every launch
/// calls it: one that cannot name its data folder grants nothing, and says so to each ask.
pub(crate) fn initialize(
    app_data: Option<&Path>,
    repository_of: RepositoryOf,
    file_manager: FileManager,
) {
    file_manager::initialize(file_manager);
    grants::initialize(
        app_data.map(|store| GrantRecords {
            vaults: store.join("granted-vault-roots.json"),
            sources: store.join("granted-source-roots.json"),
            app_vault_container: own_container(),
        }),
        repository_of,
    );
    if let Some(store) = app_data {
        last_place::initialize(store.join("last-places.json"));
        merged_looks::initialize(store);
        undo_store::initialize(store.join("agent-undo"));
    }
}

/// [`undo_store::finish_removals`], sparing what this launch grants without the list: the app's own
/// folder of vaults, and `launched`.
pub(crate) fn finish_removals(launched: Vec<PathBuf>) {
    undo_store::finish_removals(&spared(launched, own_container().as_deref()));
}

/// Ends a start of the app that a build for tests left behind (`cargo build --all-targets`): it would
/// open a folder nobody granted.
pub(crate) fn refuse_grants_nobody_gave() {
    let is_open = grants::GRANTS_STAND_IN;
    assert!(
        !is_open,
        "this build is for tests and grants every folder: start the app with `pnpm desktop:dev`"
    );
}

fn spared(mut launched: Vec<PathBuf>, container: Option<&Path>) -> Vec<PathBuf> {
    launched.extend(container.map(grants::place_of));
    launched
}

fn own_container() -> Option<PathBuf> {
    crate::home::home_folder().map(|home| default_vault_parent_dir(&home))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Neither is on the person's list, so its undo copies would be deleted as those of a folder
    /// taken off.
    #[test]
    fn the_app_s_own_folder_of_vaults_and_a_launched_one_keep_their_undo_copies() {
        let home = crate::test_folder::TestFolder::new("spared-at-launch");
        let container = default_vault_parent_dir(&home);
        std::fs::create_dir(&container).unwrap();
        let launched = home.join("launched");
        assert_eq!(
            spared(vec![launched.clone()], Some(&container)),
            [launched, grants::place_of(&container)]
        );
    }
}
