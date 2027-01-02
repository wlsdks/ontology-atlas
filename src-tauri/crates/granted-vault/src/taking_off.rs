//! Taking a folder off the app's list, and all that Atlas keeps of it: a mark on its undo store, the
//! records of the grants, what stands above this crate and its undo store, its last place, and its search
//! index at the end. A quit between two steps leaves what the next launch or the person can end.

use std::path::{Path, PathBuf};

use crate::blocking::run_blocking;
use crate::grants::{self, ListedBy, ListedFolder, TakenOff};
use crate::{chosen_projects, last_place, removal, scope, undo_store};

/// Who else keeps something of a folder. The root names them: their modules stand above the vault.
pub struct KeptOfFolders {
    pub forget_improve_history: fn(&Path) -> std::io::Result<()>,
    pub forget_workaround_weeks: fn(&tauri::AppHandle, &Path),
    pub forget_ticket_ties: fn(&tauri::AppHandle, &Leaving),
    pub clear_ticket_ties: fn(&tauri::AppHandle),
    /// The copies of what agents changed, of one folder or of all.
    pub forget_agent_steps: fn(&tauri::AppHandle, Option<&Path>) -> std::io::Result<()>,
    /// The search index of one folder, by the real path its commands knew it by.
    pub delete_search_index: fn(&Path) -> Result<(), String>,
    pub clear_kept_indexes: fn(&tauri::AppHandle),
    /// The agents in panels that work in a folder which left the list.
    pub end_talks: fn(&tauri::AppHandle),
    pub chosen_projects: fn(&tauri::AppHandle) -> folder_projects::Desk,
}

/// A folder that leaves the list, and what stays on it.
#[derive(Debug, Clone, Copy)]
pub struct Leaving<'a> {
    pub root: &'a Path,
    /// The code folders its map reads.
    pub code: &'a [PathBuf],
    /// Each folder still listed, and the code folders their maps read.
    pub staying: &'a [PathBuf],
}

/// How a refusal begins where no list grants the folder.
pub(super) const PERMISSION_NOT_FOUND: &str = "folder-permission-not-found";

/// A folder taken off the app's folder list, which keeps `staying_root_paths`: its index, its agent
/// undo store, its workaround weeks, what the tickets of its repositories changed where nothing listed lies in
/// one, what agents of tasks changed in them, and the Harness Improve history of the repositories
/// at it are deleted at once, whichever build of Atlas wrote them, as the person asked for it; its last place on the map, in
/// this build's file. The grants go that `vault_removals_told` said. Of a folder no list grants only
/// the undo store goes (`folder-permission-not-found`). When a staying path is the same folder,
/// nothing goes. Nothing is deleted when the list itself could not be written
/// (`folder-list-not-saved`) or is a newer Atlas's (`folder-list-newer`). The folder stays on the list
/// when what Atlas keeps of it could not be deleted (`folder-traces-not-deleted`); its index alone
/// does not hold it there, as one left behind goes after two weeks. Without `root_path`, every grant
/// goes that a record holds, a row or none, every undo store, what tickets changed and
/// what agents of tasks did. A picked folder of several projects
/// takes those opened from it (`crate::chosen_projects`).
#[tauri::command]
pub async fn vault_index_forget(
    app: tauri::AppHandle,
    kept: tauri::State<'_, KeptOfFolders>,
    root_path: Option<String>,
    staying_root_paths: Vec<String>,
) -> Result<(), String> {
    let KeptOfFolders {
        forget_improve_history,
        forget_workaround_weeks,
        forget_ticket_ties,
        clear_ticket_ties,
        forget_agent_steps,
        delete_search_index,
        clear_kept_indexes,
        end_talks,
        chosen_projects,
    } = *kept;
    let chosen = chosen_projects(&app);
    let handle = app.clone();
    let forget_history = move |leaving: &Leaving| {
        let root = &confined_files::verbatim::as_once_canonical(leaving.root);
        forget_workaround_weeks(&handle, root);
        forget_beside_steps(
            || forget_ticket_ties(&handle, leaving),
            || forget_agent_steps(&handle, Some(leaving.root)),
        )?;
        forget_improve_history(root)
    };
    run_blocking(move || {
        let forgotten = match root_path {
            Some(root_path) => chosen_projects::forget(
                &chosen,
                &root_path,
                &staying_root_paths,
                forget_history,
                delete_search_index,
            ),
            None => clear_all(
                &chosen,
                || clear_ticket_ties(&app),
                || forget_agent_steps(&app, None),
            ),
        };
        // After the grants: until then a page may ask about the folder and have one made.
        clear_kept_indexes(&app);
        // Also after a refusal, which may come once a part was taken off.
        end_talks(&app);
        forgotten
    })
    .await
}

/// What tickets changed is made again from Git, so it goes whether or not the steps can.
pub(super) fn forget_beside_steps(
    forget_ties: impl FnOnce(),
    forget_steps: impl FnOnce() -> std::io::Result<()>,
) -> std::io::Result<()> {
    forget_ties();
    forget_steps()
}

/// The lists first, as what undoes an agent's work may not go while its folder stays listed.
pub(super) fn clear_all(
    chosen: &folder_projects::Desk,
    clear_ties: impl FnOnce(),
    forget_steps: impl FnOnce() -> std::io::Result<()>,
) -> Result<(), String> {
    chosen_projects::forget_everything(chosen, || forget_beside_steps(clear_ties, forget_steps))
}

fn not_deleted(why: String) -> String {
    log::error!("what Atlas keeps of a folder off the list could not be deleted: {why}");
    atlas_contract::coded_error::coded("folder-traces-not-deleted", why)
}

/// `delete` runs when no record grants anything any more. Where it fails every grant is recorded again, so
/// that the person can ask again.
pub(super) fn forget_every_grant(
    delete: impl FnOnce() -> std::io::Result<()>,
) -> Result<(), String> {
    let marks = undo_store::mark_every();
    let forgotten = match grants::removal::forget_everything() {
        Ok(forgotten) => forgotten,
        Err(why) => {
            undo_store::unmark_every(marks);
            return Err(why);
        }
    };
    if let Err(why) = delete() {
        grants::removal::put_back_everything(forgotten);
        undo_store::unmark_every(marks);
        return Err(not_deleted(why.to_string()));
    }
    undo_store::forget_every().map_err(not_deleted)
}

/// How a folder is known to be on the list.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Known {
    ByItsGrant,
    /// Chosen in a picked folder, or a map in such a project: the folder's row is on the list for it.
    Chosen,
    /// The picked folder of a choice.
    ByItsChoice,
}

/// What stays when a folder leaves the list.
#[derive(Debug)]
pub(super) struct Staying<'a> {
    pub rows: &'a [String],
    /// The picked folders whose projects were chosen, rows of which are granted nothing; `None` where
    /// any row may be one.
    pub folders_of_choices: Option<&'a [PathBuf]>,
    /// Projects chosen in them. The choice grants them, and what Atlas keeps of them stays with it.
    pub chosen: &'a [PathBuf],
}

#[cfg(any(test, feature = "test-hooks"))]
impl<'a> Staying<'a> {
    pub(super) const fn of_rows(rows: &'a [String]) -> Self {
        Self {
            rows,
            folders_of_choices: Some(&[]),
            chosen: &[],
        }
    }
}

impl Staying<'_> {
    fn listed(&self) -> Vec<ListedFolder> {
        let rows = self.rows.iter().map(Path::new);
        let rows = rows.filter(|path| path.is_absolute()).map(|path| {
            let mut folder = removal::listed_folder(path);
            let of_choices = self.folders_of_choices;
            if of_choices.is_none_or(|folders| folders.contains(&folder.place)) {
                folder.by = ListedBy::RowOfChoices;
            }
            folder
        });
        let chosen = self
            .chosen
            .iter()
            .map(|path| removal::chosen_folder(path, ListedBy::Choice));
        rows.chain(chosen).collect()
    }
}

pub(super) fn forget_folder(
    root_path: &str,
    staying: &Staying,
    known: Known,
    forget_history: impl FnOnce(&Leaving) -> std::io::Result<()>,
    delete_index: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let named = PathBuf::from(root_path);
    if !named.is_absolute() {
        return Err("vault-index-forget-needs-an-absolute-path".into());
    }
    let folder = match known {
        // The list holds real paths.
        Known::ByItsGrant => removal::listed_folder(&named),
        Known::Chosen => removal::chosen_folder(&named, ListedBy::Choice),
        Known::ByItsChoice => removal::chosen_folder(&named, ListedBy::RowOfChoices),
    };
    let is_another_there = known != Known::ByItsGrant && removal::leads_elsewhere(&named);
    let (root, code) = (folder.place.clone(), folder.code.likely().to_vec());
    // Its row grants only the projects chosen in it, and those stand beside it.
    let is_only_picked = |folder: &ListedFolder| {
        folder.by == ListedBy::RowOfChoices && staying.folders_of_choices.is_some()
    };
    let listed = staying.listed();
    let is_granted = is_granted_now(&named);
    // Another row lists the same folder by another name: only this row goes.
    let stays_by = |is: fn(ListedBy) -> bool| {
        (listed.iter()).any(|folder| folder.place == root && is(folder.by))
    };
    if stays_by(|by| by != ListedBy::Choice) {
        return Ok(());
    }
    if stays_by(|by| by == ListedBy::Choice) {
        // Its own grant goes with its row, and the rest stays with the choice.
        return grants::removal::forget(&TakenOff {
            removed: &[folder],
            staying: &listed,
        })
        .map(|_| ());
    }
    if is_another_there {
        // What is there now is not what leaves, so nothing that is found by it is deleted.
        grants::removal::forget(&TakenOff {
            removed: &[folder],
            staying: &listed,
        })?;
        return undo_store::forget_at(&root).map_err(not_deleted);
    }
    // Before the list is written, so a launch can end a removal that a crash cut short.
    let is_newly_marked = undo_store::mark_taken_off(&root).map_err(not_deleted)?;
    let unmark = || {
        if is_newly_marked {
            undo_store::unmark(&root);
        }
    };
    // Before anything is deleted, and for a granted folder too: a launch grants what the list holds.
    let change = grants::removal::forget(&TakenOff {
        removed: &[folder],
        staying: &listed,
    })
    .inspect_err(|_| unmark())?;
    let is_listed = change.is_known || is_granted || known == Known::Chosen;
    let deleted = if is_listed {
        let stays = listed.iter().filter(|folder| !is_only_picked(folder));
        let stays = stays.flat_map(|folder| {
            let code = folder.code.likely().iter();
            std::iter::once(&folder.place).chain(code).cloned()
        });
        let leaving = Leaving {
            root: &root,
            code: &code,
            staying: &stays.collect::<Vec<_>>(),
        };
        delete_traces(&leaving, forget_history)
    } else {
        // The person agreed to delete the undo copies, and a list that lost the folder is no reason
        // to keep them.
        undo_store::forget(&root)
    };
    if let Err(why) = deleted {
        grants::removal::put_back(&change);
        unmark();
        return Err(not_deleted(why));
    }
    if !is_listed {
        return Err(atlas_contract::coded_error::coded(
            PERMISSION_NOT_FOUND,
            "no recorded folder grants it",
        ));
    }
    last_place::forget(&root);
    let deleted = delete_index(&confined_files::verbatim::as_once_canonical(&root));
    if known == Known::ByItsGrant {
        return deleted;
    }
    // The other projects of the choice, and the choice, go all the same: the index is swept later.
    if let Err(why) = deleted {
        log::warn!("the index of a project that left the list stays for now: {why}");
    }
    Ok(())
}

/// The undo copies go last. Where the Improve history is refused, as while the file that says whose it is
/// cannot be read, the folder keeps both; the workaround weeks, the ticket ties and the agents' steps, which
/// `forget_history` deletes before it, are gone by then.
fn delete_traces(
    leaving: &Leaving,
    forget_history: impl FnOnce(&Leaving) -> std::io::Result<()>,
) -> Result<(), String> {
    forget_history(leaving).map_err(|error| error.to_string())?;
    undo_store::forget(leaving.root)
}

fn is_spelled_plainly(root: &Path) -> bool {
    !root
        .components()
        .any(|part| matches!(part, std::path::Component::ParentDir))
}

/// Whether a name the page gives is a folder granted in this launch, as every listed folder the
/// launch restored is, one taken off the list included. Any other name is looked for in the list
/// (`grants::removal`); one that is not there loses its undo store alone and is
/// answered alike, on the disk or not, so the page learns nothing of it.
fn is_granted_now(root: &Path) -> bool {
    (is_spelled_plainly(root) && grants::is_vault_granted(root))
        || (scope::may_look_at(root)
            && confined_files::verbatim::canonicalize(root)
                .is_ok_and(|real| grants::is_vault_granted(&real)))
}

/// Takes the row at `root_path` off a list that has no picked folder and keeps `rows`, for the tests of
/// the search index, which stands above.
#[cfg(any(test, feature = "test-hooks"))]
pub fn take_row_off(
    root_path: &str,
    rows: &[String],
    delete_index: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let staying = Staying::of_rows(rows);
    forget_folder(
        root_path,
        &staying,
        Known::ByItsGrant,
        |_| Ok(()),
        delete_index,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::grants::EnforcedScope;
    use ::confined_files::fault_points::{Fault, FaultRun};

    fn forget_folder(root_path: &str, staying: &[String]) -> Result<(), String> {
        take_row_off(root_path, staying, |_| Ok(()))
    }

    fn temp_vault(label: &str) -> crate::test_folder::TestFolder {
        let dir = crate::test_folder::TestFolder::canonical(&format!("taken-off-{label}"));
        std::fs::write(dir.join("a.md"), "quillwort").unwrap();
        dir
    }

    /// A relative name is one the disk is not asked about, as a share nobody chose a folder on is.
    #[cfg(unix)]
    #[test]
    fn a_name_the_disk_may_not_be_asked_about_is_not_followed() {
        let base = crate::test_folder::TestFolder::canonical("named-by-a-link");
        let vault = base.join("vault");
        std::fs::create_dir(&vault).unwrap();
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        let linked = base.join("linked");
        std::os::unix::fs::symlink(&vault, &linked).unwrap();
        assert!(is_granted_now(&linked));
        let up = std::env::current_dir().unwrap().components().count() - 1;
        let relative = PathBuf::from("../".repeat(up)).join(vault.strip_prefix("/").unwrap());
        assert!(relative.is_dir());
        assert!(!is_granted_now(&relative));
    }

    fn chosen_and_opened(root: &Path) {
        crate::location::choose(root);
        crate::location::opened(root, Some(root));
    }

    /// On Windows the list spells a folder plainly and the index, the undo store and the last place
    /// spell it `\\?\`: a removal goes from the first to the second, for a folder that is gone too.
    #[test]
    fn a_folder_that_is_gone_is_named_as_when_it_was_there() {
        let vault = temp_vault("forget-named");
        let named = confined_files::verbatim::canonicalize(&*vault).unwrap();
        let as_named_now =
            || confined_files::verbatim::as_once_canonical(&crate::grants::place_of(&named));
        assert_eq!(as_named_now(), named);
        std::fs::remove_dir_all(&*vault).unwrap();
        assert_eq!(as_named_now(), named);
    }

    #[test]
    fn a_folder_chosen_and_taken_off_in_one_launch_is_not_granted_by_the_next() {
        let vault = temp_vault("forget-chosen");
        let folder = confined_files::verbatim::canonicalize(&*vault).unwrap();
        let records = crate::test_folder::TestFolder::plain("forget-chosen-records");
        let store = records.join("granted-vault-roots.json");
        let sources = records.join("granted-source-roots.json");
        {
            let _launch = EnforcedScope::restoring(&store, &sources);
            crate::grants::grant_vault_root(&folder);
            assert_eq!(forget_folder(&folder.to_string_lossy(), &[]), Ok(()));
            assert!(
                crate::grants::is_vault_granted(&folder),
                "this launch keeps its grant"
            );
        }
        let _next = EnforcedScope::restoring(&store, &sources);
        assert!(!crate::grants::is_vault_granted(&folder));
        assert!(!crate::grants::is_recorded_missing(&folder));
    }

    #[test]
    fn a_folder_chosen_beside_a_newer_list_is_taken_off_and_no_later_choice_records_it() {
        const NEWER: &[u8] = include_bytes!(
            "../../../tests/fixtures/format-plus-one/grants/granted-vault-roots.json"
        );
        let vault = temp_vault("forget-beside-newer");
        let other = temp_vault("forget-beside-newer-other");
        let [folder, other] =
            [&vault, &other].map(|root| confined_files::verbatim::canonicalize(&**root).unwrap());
        let records = crate::test_folder::TestFolder::plain("forget-beside-newer-records");
        let store = records.join("granted-vault-roots.json");
        let sources = records.join("granted-source-roots.json");
        std::fs::write(&store, NEWER).unwrap();
        {
            let _launch = EnforcedScope::restoring(&store, &sources);
            crate::grants::grant_vault_root(&folder);
            assert_eq!(forget_folder(&folder.to_string_lossy(), &[]), Ok(()));
            assert_eq!(std::fs::read(&store).unwrap(), NEWER);

            std::fs::remove_file(&store).unwrap();
            crate::grants::grant_vault_root(&other);
        }
        let _next = EnforcedScope::restoring(&store, &sources);
        assert!(crate::grants::is_vault_granted(&other));
        assert!(!crate::grants::is_vault_granted(&folder));
    }

    /// The folder a person picks, `shop`, holds the maps the page opens and lists.
    fn picked_shop(records: &Path, maps: &[&str]) -> (crate::test_folder::TestFolder, PathBuf) {
        let base = temp_vault("forget-inside");
        let shop = confined_files::verbatim::canonicalize(&*base)
            .unwrap()
            .join("shop");
        for map in maps {
            std::fs::create_dir_all(shop.join(map)).unwrap();
        }
        let recorded = serde_json::to_vec(&[dunce::simplified(&shop)]).unwrap();
        std::fs::write(records.join("granted-vault-roots.json"), recorded).unwrap();
        (base, shop)
    }

    fn launch_from(records: &Path) -> EnforcedScope {
        EnforcedScope::restoring(
            &records.join("granted-vault-roots.json"),
            &records.join("granted-source-roots.json"),
        )
    }

    fn taking_off(root: &Path, staying: &[&Path]) -> Result<(), String> {
        let staying: Vec<String> = staying
            .iter()
            .map(|root| root.to_string_lossy().into_owned())
            .collect();
        forget_folder(&root.to_string_lossy(), &staying)
    }

    #[test]
    fn a_map_inside_the_folder_picked_takes_that_grant_with_it_and_leaves_its_neighbours() {
        let records = crate::test_folder::TestFolder::plain("forget-inside-records");
        let (base, shop) = picked_shop(&records, &["atlas", "docs", "docs/sub"]);
        let outside = base.join("outside");
        std::fs::create_dir(&outside).unwrap();
        {
            let _launch = launch_from(&records);
            let staying = [&*shop.join("docs"), &*outside, Path::new("/")];
            assert_eq!(taking_off(&shop.join("atlas"), &staying), Ok(()));
        }
        let _next = launch_from(&records);
        let granted = |path: &Path| crate::grants::is_vault_granted(path);
        assert!(granted(&shop.join("docs/sub")));
        for refused in [&*shop, &*shop.join("atlas"), &*outside] {
            assert!(!granted(refused), "{}", refused.display());
        }
    }

    #[test]
    fn a_folder_still_listed_above_the_one_taken_off_keeps_its_grant() {
        for staying in ["", "maps"] {
            let records = crate::test_folder::TestFolder::plain("forget-above-records");
            let (_base, shop) = picked_shop(&records, &["maps/atlas"]);
            let above = shop.join(staying);
            {
                let _launch = launch_from(&records);
                assert_eq!(taking_off(&shop.join("maps/atlas"), &[&above]), Ok(()));
            }
            let _next = launch_from(&records);
            assert!(crate::grants::is_vault_granted(&above));
            assert_eq!(crate::grants::is_vault_granted(&shop), staying.is_empty());
        }
    }

    #[test]
    fn a_grant_that_cannot_be_narrowed_changes_nothing() {
        let records = crate::test_folder::TestFolder::plain("forget-narrow-refused-records");
        let (_base, shop) = picked_shop(&records, &["atlas", "docs"]);
        let store = records.join("granted-vault-roots.json");
        let before = std::fs::read(&store).unwrap();
        let undo = crate::undo_store::test_store_folder(&records, &shop.join("atlas"));
        std::fs::create_dir_all(&undo).unwrap();
        let _launch = launch_from(&records);

        // The mark is refused, then, with the mark there, the deletion.
        for is_marked in [false, true] {
            if is_marked {
                assert_eq!(
                    crate::undo_store::mark_taken_off(&shop.join("atlas")),
                    Ok(true)
                );
            }
            let held = FaultRun::under(&undo, 0, Fault::Fails);
            let refused = taking_off(&shop.join("atlas"), &[&shop.join("docs")]).unwrap_err();
            drop(held);
            assert!(
                refused.starts_with("folder-traces-not-deleted"),
                "{refused}"
            );
            let (now, was): (Vec<PathBuf>, Vec<PathBuf>) = (
                serde_json::from_slice(&std::fs::read(&store).unwrap()).unwrap(),
                serde_json::from_slice(&before).unwrap(),
            );
            assert_eq!(now, was);
        }
        std::fs::remove_dir_all(&undo).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_picked_through_a_link_is_taken_off_once_its_drive_is_gone() {
        let records = crate::test_folder::TestFolder::plain("forget-link-records");
        let (base, shop) = picked_shop(&records, &["atlas"]);
        let link = base.join("link");
        std::os::unix::fs::symlink(&shop, &link).unwrap();
        std::fs::rename(&shop, base.join("detached")).unwrap();
        {
            let _launch = launch_from(&records);
            assert_eq!(taking_off(&link.join("atlas"), &[]), Ok(()));
            let lost = taking_off(&base.join("never").join("atlas"), &[]).unwrap_err();
            assert!(lost.starts_with("folder-permission-not-found"), "{lost}");
        }
        std::fs::rename(base.join("detached"), &shop).unwrap();
        let _next = launch_from(&records);
        assert!(!crate::grants::is_vault_granted(&shop));
    }

    #[test]
    fn a_folder_chosen_here_that_a_newer_list_holds_too_is_not_said_to_be_off_it() {
        let vault = temp_vault("forget-on-newer");
        let folder = confined_files::verbatim::canonicalize(&*vault).unwrap();
        let records = crate::test_folder::TestFolder::plain("forget-on-newer-records");
        let store = records.join("granted-vault-roots.json");
        let holds = serde_json::json!({"format": 2, "roots": [{"path": folder.parent().unwrap()}]});
        for newer in [
            holds.to_string(),
            r#"{"format":2,"roots":"c2hvcA=="}"#.into(),
        ] {
            std::fs::write(&store, &newer).unwrap();
            {
                let _launch = launch_from(&records);
                crate::grants::grant_vault_root(&folder);
                let refused = taking_off(&folder, &[]).unwrap_err();
                assert!(refused.starts_with("folder-list-newer"), "{refused}");
                assert_eq!(std::fs::read_to_string(&store).unwrap(), newer);
                std::fs::remove_file(&store).unwrap();
                crate::grants::grant_vault_root(&records);
            }
            let _next = launch_from(&records);
            assert!(!crate::grants::is_vault_granted(&folder), "{newer}");
        }
    }

    #[test]
    fn the_folder_picked_around_a_map_keeps_the_undo_of_its_open_turn() {
        let records = crate::test_folder::TestFolder::plain("forget-around-records");
        let (_base, shop) = picked_shop(&records, &["atlas"]);
        let map = shop.join("atlas");
        let stores = crate::undo_store::test_store_folder(&records, &map);
        let undo = agent_undo::UndoStore::new(stores.parent().unwrap(), &map);
        let _launch = launch_from(&records);

        let turn = undo.begin_turn("talk", false).unwrap().turn_id;
        assert_eq!(taking_off(&map, &[]), Ok(()));
        chosen_and_opened(&shop);
        std::fs::write(map.join("a.md"), "the agent's").unwrap();
        undo.end_turn("talk", &turn, false, agent_undo::AgentWindow::Unknown)
            .unwrap();
        assert_eq!(undo.changes("talk").unwrap().groups.len(), 1);
        assert_eq!(taking_off(&map, &[]), Ok(()));
    }

    /// The undo store of `root` once an agent's turn in it has ended.
    fn undo_with_a_turn(records: &Path, root: &Path) -> PathBuf {
        std::fs::create_dir_all(root).unwrap();
        let place = crate::undo_store::test_store_folder(records, root);
        let undo = agent_undo::UndoStore::new(place.parent().unwrap(), root);
        let turn = undo.begin_turn("talk", false).unwrap().turn_id;
        std::fs::write(root.join("a.md"), "the agent's").unwrap();
        undo.end_turn("talk", &turn, false, agent_undo::AgentWindow::Unknown)
            .unwrap();
        place
    }

    #[cfg(unix)]
    #[test]
    fn a_row_whose_folder_is_listed_by_another_name_leaves_alone() {
        let records = crate::test_folder::TestFolder::plain("forget-twin-records");
        let (base, shop) = picked_shop(&records, &["atlas"]);
        let real = shop.join("atlas");
        let link = base.join("link");
        std::os::unix::fs::symlink(&shop, &link).unwrap();
        let undo = undo_with_a_turn(&records, &real);
        {
            let _launch = launch_from(&records);
            assert_eq!(taking_off(&link.join("atlas"), &[&real]), Ok(()));
            assert!(undo.exists());
        }
        {
            let _next = launch_from(&records);
            assert!(crate::grants::is_vault_granted(&shop));
            assert_eq!(taking_off(&real, &[]), Ok(()));
            assert!(!undo.exists());
        }

        // The list lost the folder: the other row still needs its undo.
        let undo = undo_with_a_turn(&records, &real);
        std::fs::write(records.join("granted-vault-roots.json"), "[]").unwrap();
        let _last = launch_from(&records);
        assert_eq!(taking_off(&link.join("atlas"), &[&real]), Ok(()));
        assert!(undo.exists());
    }

    #[test]
    fn a_launch_deletes_only_the_undo_a_removal_marked_and_no_list_holds() {
        const NEWER: &str =
            include_str!("../../../tests/fixtures/format-plus-one/grants/granted-vault-roots.json");
        let records = crate::test_folder::TestFolder::plain("forget-sweep-records");
        let (base, shop) = picked_shop(&records, &["atlas"]);
        let store = records.join("granted-vault-roots.json");
        let roots = ["off", "spared", "drive", "never-taken-off"].map(|name| base.join(name));
        let [off, spared, gone, unmarked] = roots.each_ref().map(|r| undo_with_a_turn(&records, r));
        let map = undo_with_a_turn(&records, &shop.join("atlas"));
        for root in [&roots[0], &roots[1], &roots[2], &shop.join("atlas")] {
            assert_eq!(crate::undo_store::mark_taken_off(root), Ok(true));
        }
        let listed = serde_json::to_string(&[&shop, &roots[2]]).unwrap();
        std::fs::remove_dir_all(&roots[2]).unwrap();
        let sweep = || crate::undo_store::finish_removals(std::slice::from_ref(&roots[1]));

        for unsure in [Some(NEWER), Some("[\"/cut"), None] {
            match unsure {
                Some(text) => std::fs::write(&store, text).unwrap(),
                None => std::fs::remove_file(&store).unwrap(),
            }
            let _launch = launch_from(&records);
            sweep();
            assert!(off.exists(), "{unsure:?}");
        }
        std::fs::write(&store, listed).unwrap();
        {
            let _launch = launch_from(&records);
            let held = FaultRun::unreadable(&store);
            sweep();
            drop(held);
            assert!(off.exists());
            sweep();
            assert!(!off.exists());
        }
        // The list lost what it held, and the person took none of it off.
        std::fs::write(&store, "[]").unwrap();
        let _launch = launch_from(&records);
        sweep();
        for kept in [&map, &spared, &gone, &unmarked] {
            assert!(kept.exists(), "{}", kept.display());
            std::fs::remove_dir_all(kept).unwrap();
        }
    }

    #[test]
    fn a_removal_that_failed_or_was_taken_back_leaves_no_mark() {
        let records = crate::test_folder::TestFolder::plain("forget-unmarked-records");
        let (base, shop) = picked_shop(&records, &["atlas"]);
        let store = records.join("granted-vault-roots.json");
        let map = shop.join("atlas");
        let undo = undo_with_a_turn(&records, &map);
        let around = base.join("around");
        let inner = undo_with_a_turn(&records, &around.join("map"));
        {
            let _launch = launch_from(&records);
            let held = FaultRun::unreadable(&store);
            let refused = taking_off(&map, &[]).unwrap_err();
            drop(held);
            assert!(refused.starts_with("folder-list-not-saved"), "{refused}");

            assert_eq!(
                crate::undo_store::mark_taken_off(&around.join("map")),
                Ok(true)
            );
            chosen_and_opened(&around);
        }
        std::fs::write(&store, "[]").unwrap();
        let _next = launch_from(&records);
        crate::undo_store::finish_removals(&[]);
        assert!(undo.exists() && inner.exists());

        // No mark and no permission left: the row is still the person's way to delete it.
        for root in [&map, &around.join("map")] {
            let lost = taking_off(root, &[]).unwrap_err();
            assert!(lost.starts_with("folder-permission-not-found"), "{lost}");
        }
        assert!(!undo.exists() && !inner.exists());
    }

    #[test]
    fn a_folder_taken_off_during_a_turn_is_marked_until_its_undo_goes() {
        let records = crate::test_folder::TestFolder::plain("forget-marked-turn-records");
        let (_base, shop) = picked_shop(&records, &["atlas"]);
        let map = shop.join("atlas");
        let place = undo_with_a_turn(&records, &map);
        let undo = agent_undo::UndoStore::new(place.parent().unwrap(), &map);
        let _launch = launch_from(&records);
        let turn = undo.begin_turn("talk", false).unwrap().turn_id;
        assert_eq!(taking_off(&map, &[]), Ok(()));
        assert_eq!(crate::undo_store::mark_taken_off(&map), Ok(false));
        undo.end_turn("talk", &turn, false, agent_undo::AgentWindow::Unknown)
            .unwrap();
        assert!(!place.exists());
    }

    #[test]
    fn a_folder_taken_off_and_chosen_again_during_a_turn_keeps_that_turns_undo() {
        let vault = temp_vault("forget-mid-turn");
        let folder = confined_files::verbatim::canonicalize(&*vault).unwrap();
        let named = folder.to_string_lossy().into_owned();
        let records = crate::test_folder::TestFolder::plain("forget-mid-turn-records");
        let stores = crate::undo_store::test_store_folder(&records, &folder);
        let undo = agent_undo::UndoStore::new(stores.parent().unwrap(), &folder);
        let _launch = EnforcedScope::restoring(
            &records.join("granted-vault-roots.json"),
            &records.join("granted-source-roots.json"),
        );
        chosen_and_opened(&folder);

        let turn = undo.begin_turn("talk", false).unwrap().turn_id;
        assert_eq!(forget_folder(&named, &[]), Ok(()));
        chosen_and_opened(&folder);
        std::fs::write(folder.join("a.md"), "the agent's").unwrap();
        undo.end_turn("talk", &turn, false, agent_undo::AgentWindow::Unknown)
            .unwrap();

        assert_eq!(undo.changes("talk").unwrap().groups.len(), 1);
        assert_eq!(forget_folder(&named, &[]), Ok(()));
        assert!(!stores.exists());
    }

    #[test]
    fn a_folder_whose_undo_copies_could_not_be_deleted_stays_on_the_list() {
        let gone = temp_vault("forget-undeleted");
        let folder = confined_files::verbatim::canonicalize(&*gone).unwrap();
        std::fs::remove_dir_all(&*gone).unwrap();
        let records = crate::test_folder::TestFolder::plain("forget-undeleted-records");
        let store = records.join("granted-vault-roots.json");
        let recorded = serde_json::to_vec_pretty(&[dunce::simplified(&folder)]).unwrap();
        std::fs::write(&store, &recorded).unwrap();
        let _scope = EnforcedScope::restoring(&store, &records.join("granted-source-roots.json"));
        let undo = crate::undo_store::test_store_folder(&records, &folder);
        std::fs::create_dir_all(&undo).unwrap();
        assert_eq!(crate::undo_store::mark_taken_off(&folder), Ok(true));

        let held = FaultRun::under(&undo, 0, Fault::Fails);
        let refused = forget_folder(&folder.to_string_lossy(), &[]).unwrap_err();
        drop(held);
        assert!(
            refused.starts_with("folder-traces-not-deleted"),
            "{refused}"
        );
        assert_eq!(std::fs::read(&store).unwrap(), recorded);

        assert_eq!(forget_folder(&folder.to_string_lossy(), &[]), Ok(()));
        assert!(!undo.exists());
        assert_eq!(std::fs::read(&store).unwrap(), b"[]");
    }

    /// What a quit can cut short is found by the mark and the list; an index left behind goes by itself.
    #[test]
    fn the_search_index_goes_once_and_after_all_else_that_is_kept_of_the_folder() {
        let records = crate::test_folder::TestFolder::plain("forget-order-records");
        let (_base, shop) = picked_shop(&records, &["atlas"]);
        let map = shop.join("atlas");
        let undo = undo_with_a_turn(&records, &map);
        let store = records.join("granted-vault-roots.json");
        let _launch = launch_from(&records);
        let steps = std::cell::RefCell::new(Vec::new());
        let forget_history = |leaving: &Leaving| {
            let root = leaving.root;
            assert_eq!(std::fs::read(&store).unwrap(), b"[]", "the list first");
            assert_eq!(undo_store::mark_taken_off(root), Ok(false), "and marked");
            assert!(undo.exists());
            steps.borrow_mut().push(("history", root.to_path_buf()));
            Ok(())
        };
        let delete_index = |root: &Path| {
            assert!(!undo.exists());
            steps.borrow_mut().push(("index", root.to_path_buf()));
            Err("in use".to_string())
        };
        let taken = super::forget_folder(
            &map.to_string_lossy(),
            &Staying::of_rows(&[]),
            Known::ByItsGrant,
            forget_history,
            delete_index,
        );
        assert_eq!(taken, Err("in use".into()), "the page is told");
        assert_eq!(std::fs::read(&store).unwrap(), b"[]", "it is off the list");
        let kept_as = |root: &Path| dunce::simplified(root).to_path_buf();
        let steps = steps.into_inner();
        let named: Vec<_> = steps
            .iter()
            .map(|(what, at)| (*what, kept_as(at)))
            .collect();
        assert_eq!(
            named,
            [("history", kept_as(&map)), ("index", kept_as(&map))]
        );
    }

    #[test]
    fn a_folder_whose_history_cannot_be_told_keeps_its_undo_copies() {
        let folder = temp_vault("forget-untold");
        let stores = crate::test_folder::TestFolder::plain("forget-untold-stores");
        let real = confined_files::verbatim::canonicalize(&*folder).unwrap();
        let undo = crate::undo_store::test_store_folder(&stores, &real);
        std::fs::create_dir_all(&undo).unwrap();

        let real = Leaving {
            root: &real,
            code: &[],
            staying: &[],
        };
        delete_traces(&real, |_| Err(std::io::ErrorKind::PermissionDenied.into())).unwrap_err();
        assert!(undo.exists());

        delete_traces(&real, |_| Ok(())).unwrap();
        assert!(!undo.exists());
    }
}
