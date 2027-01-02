//! What a picked folder of several projects takes with it when it leaves the app's list: what Atlas
//! keeps of the projects that were opened from it, and the choice itself, which is what grants them.

use std::io;
use std::path::{Path, PathBuf};

use atlas_contract::coded_error::coded;
use folder_answers::picked_folder::MAP_PLACES;
use folder_projects::{Desk, NotForgotten};

use super::grants::{keep_chosen_project, place_of};
use super::taking_off::{
    Known, Leaving, PERMISSION_NOT_FOUND, Staying, forget_every_grant, forget_folder,
};

/// As [`forget_folder`]. What a picked folder still has open stays, whichever row goes. When one could
/// not be taken, the choice stays, and with it the row to try again by.
pub(super) fn forget(
    desk: &Desk,
    root_path: &str,
    rows: &[String],
    forget_history: impl Fn(&Leaving) -> io::Result<()>,
    delete_index: impl Fn(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let taken = desk.forget(Path::new(root_path), |leaving| {
        let folders_of_choices = leaving.other_folders.as_deref();
        let staying = Staying {
            rows,
            folders_of_choices,
            chosen: &leaving.elsewhere,
        };
        let forget = |folder: &str, known| {
            forget_folder(folder, &staying, known, &forget_history, &delete_index)
        };
        let Some(projects) = &leaving.projects else {
            return forget(root_path, Known::ByItsGrant);
        };
        let rows: Vec<PathBuf> = rows.iter().map(|row| place_of(Path::new(row))).collect();
        if let Some(folders) = folders_of_choices {
            for project in projects {
                keep_rows_in(project, &rows, folders);
            }
        }
        for place in projects.iter().chain(&leaving.former) {
            // A project is open by its map, so what Atlas keeps is under that place too.
            let is_elsewhere = leaving.elsewhere.contains(place);
            let maps = (!is_elsewhere).then(|| MAP_PLACES.map(|map| place.join(map)));
            for map in maps.into_iter().flatten() {
                forget(&map.to_string_lossy(), Known::Chosen)?;
            }
            forget(&place.to_string_lossy(), Known::Chosen)?;
        }
        // Only its projects were granted, unless the person also opened it as one.
        forget(root_path, Known::ByItsChoice).or_else(|why| {
            let was_not_granted = why.starts_with(PERMISSION_NOT_FOUND);
            was_not_granted.then_some(()).ok_or(why)
        })
    });
    taken.map_err(refusal)
}

/// A row at a project that leaves, or at a map in it, was granted by the choice, and by itself from
/// here on.
fn keep_rows_in(project: &Path, rows: &[PathBuf], folders_of_choices: &[PathBuf]) {
    let inside = (rows.iter())
        .filter(|row| confined_files::is_within(project, row) && !folders_of_choices.contains(row));
    for row in inside {
        keep_chosen_project(row);
    }
}

/// `delete` runs when neither a choice nor a grant is recorded any more; where it fails, both are again.
pub(super) fn forget_everything(
    desk: &Desk,
    delete: impl FnOnce() -> io::Result<()>,
) -> Result<(), String> {
    desk.forget_every(|| forget_every_grant(delete))
        .map_err(refusal)
}

fn refusal(why: NotForgotten) -> String {
    match why {
        NotForgotten::HeldByNewer => coded("folder-list-newer", "the choice of its projects"),
        NotForgotten::NotStored(why) => coded("folder-list-not-saved", why),
        NotForgotten::NotTaken(why) => why,
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use folder_projects::Needs;

    use super::*;
    use crate::grants::{find_repositories_with, is_source_granted, is_vault_granted};
    use crate::taking_off::{clear_all, forget_beside_steps};
    use crate::test_folder::{TestFolder, TestIndexRoot};
    use crate::{
        EnforcedScope, GrantedVault, allow_as_one, allow_chosen_projects, may_open_project,
    };

    fn forget(
        desk: &Desk,
        root_path: &str,
        rows: &[String],
        forget_history: impl Fn(&Path) -> io::Result<()>,
    ) -> Result<(), String> {
        let forget_history = |leaving: &Leaving| forget_history(leaving.root);
        super::forget(desk, root_path, rows, forget_history, |_| Ok(()))
    }

    /// `dev` with two projects, both opened, and `work` that holds one of its own.
    fn opened(folder: &TestFolder) -> Desk {
        for project in ["dev/shop", "dev/blog", "work/tool", "work/site"] {
            let git = folder.join(project).join(".git");
            std::fs::create_dir_all(&git).unwrap();
            std::fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        }
        std::fs::create_dir_all(folder.join("records")).unwrap();
        let desk = desk();
        desk.keep_in(&folder.join("records"));
        open(&desk, folder, "work", &["work/tool"]);
        open(&desk, folder, "dev", &["dev/shop", "dev/blog"]);
        desk
    }

    fn looked(desk: &Desk) {
        let began = Instant::now();
        while !desk.seen(0).is_over {
            assert!(began.elapsed() < Duration::from_secs(20));
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn open(desk: &Desk, folder: &TestFolder, picked: &str, projects: &[&str]) {
        desk.begin(&folder.join(picked));
        looked(desk);
        let projects = projects.iter().map(|one| folder.join(one)).collect();
        desk.open(&projects).unwrap();
    }

    /// A launch with the grant records of the one before it, but without the choices.
    fn grants_of(folder: &TestFolder) -> EnforcedScope {
        let records = folder.join("grants");
        std::fs::create_dir_all(&records).unwrap();
        let [vaults, sources] = ["vaults.json", "sources.json"].map(|name| records.join(name));
        EnforcedScope::restoring(&vaults, &sources)
    }

    fn desk() -> Desk {
        Desk::new(Needs {
            home: || None,
            may_open: may_open_project,
            allow: allow_chosen_projects,
            allow_as_one,
            open: |_| None,
        })
    }

    /// The next launch, as a grant that is taken lasts until Atlas quits.
    fn launch(folder: &TestFolder) -> (EnforcedScope, Desk) {
        let (scope, desk) = (grants_of(folder), desk());
        desk.keep_in(&folder.join("records"));
        (scope, desk)
    }

    fn granted(folder: &TestFolder) -> Vec<&'static str> {
        let _next = launch(folder);
        let all = ["dev/shop", "dev/blog", "work/tool"];
        let is_granted = |one: &&str| GrantedVault::named(&said(&folder.join(one))).is_ok();
        all.into_iter().filter(is_granted).collect()
    }

    fn said(path: &Path) -> String {
        path.to_string_lossy().into_owned()
    }

    #[test]
    fn the_one_project_of_a_folder_is_kept_only_once_it_was_opened() {
        for is_opened in [false, true] {
            let folder = TestFolder::plain("chosen-projects-as-one");
            let scope = grants_of(&folder);
            plant(&folder, "one/shop");
            let desk = desk();
            desk.begin(&folder.join("one"));
            looked(&desk);
            let shop = folder.join("one/shop");
            assert_eq!(desk.allow_as_one(), Ok(shop.clone()));
            assert!(is_vault_granted(&shop) && !is_vault_granted(&folder.join("one")));
            if is_opened {
                crate::location::opened(&shop, Some(&shop));
            }
            drop(scope);
            let _next = launch(&folder);
            assert_eq!(is_vault_granted(&shop), is_opened);
        }
    }

    #[test]
    fn a_picked_folder_takes_the_grants_of_its_projects_with_it() {
        let folder = TestFolder::plain("chosen-projects");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        let dev = said(&folder.join("dev"));
        let staying = vec![said(&folder.join("work")), said(&folder.join("dev/blog"))];
        assert_eq!(forget(&desk, &dev, &staying, |_| Ok(())), Ok(()));
        drop(scope);
        assert_eq!(granted(&folder), ["dev/blog", "work/tool"]);
        assert_eq!(desk.opened(0).opened, None);
        assert!(desk.reopen(&folder.join("dev")).is_err());
        assert_eq!(desk.reopen(&folder.join("work")), Ok(()));
    }

    #[test]
    fn a_project_that_cannot_be_taken_keeps_the_choice() {
        let folder = TestFolder::plain("chosen-projects-kept");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        let dev = said(&folder.join("dev"));
        let refused = forget(&desk, &dev, &[], |_| Err(io::ErrorKind::Other.into()));
        assert!(refused.is_err());
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "dev/blog", "work/tool"]);
        assert_eq!(desk.reopen(&folder.join("dev")), Ok(()));
    }

    /// The index folders that hold `word`.
    fn indexes_with(top: &Path, word: &str) -> Vec<PathBuf> {
        let entries = std::fs::read_dir(top).unwrap().flatten();
        let (folders, files): (Vec<_>, Vec<_>) =
            entries.map(|one| one.path()).partition(|one| one.is_dir());
        let holds = |file: &PathBuf| {
            let bytes = std::fs::read(file).unwrap_or_default();
            bytes.windows(word.len()).any(|at| at == word.as_bytes())
        };
        let mut found: Vec<PathBuf> = folders
            .iter()
            .flat_map(|folder| indexes_with(folder, word))
            .collect();
        found.extend(files.iter().any(holds).then(|| top.to_path_buf()));
        found
    }

    #[test]
    fn an_index_that_stays_keeps_neither_a_project_nor_the_choice() {
        let folder = TestFolder::plain("chosen-projects-index");
        let _index = TestIndexRoot::hold();
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        let shop = folder.join("dev/shop");
        std::fs::write(shop.join("a.md"), "sneezeweed").unwrap();
        let files = [vault_index::ListedFile {
            path: "a.md".into(),
            stamp: None,
        }];
        let (progress, check) = (vault_index::Progress::default(), vault_index::Check::Always);
        vault_index::sync_listed(&shop, &files, &progress, check).unwrap();
        // An index with a file that Atlas did not write is left in place, and says so.
        let indexes = indexes_with(crate::test_folder::index_root(), "sneezeweed");
        assert!(!indexes.is_empty());
        for index in &indexes {
            std::fs::write(index.join("mine.txt"), "").unwrap();
        }
        assert!(vault_index::delete(Some(&shop)).is_err());
        let refused = std::cell::Cell::new(false);
        let delete_index = |root: &Path| {
            let deleted = vault_index::delete(Some(root)).map_err(|error| error.to_string());
            refused.set(refused.get() || deleted.is_err());
            deleted
        };
        let dev = said(&folder.join("dev"));
        let forgotten = super::forget(&desk, &dev, &[], |_| Ok(()), delete_index);
        assert_eq!(forgotten, Ok(()));
        assert!(refused.get());
        drop(scope);
        assert_eq!(granted(&folder), ["work/tool"]);
    }

    #[test]
    fn what_tickets_changed_goes_with_a_folder_though_the_agents_steps_cannot() {
        let folder = TestFolder::plain("chosen-projects-steps");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        let ties_went = std::cell::Cell::new(false);
        let refused = forget(&desk, &said(&folder.join("dev")), &[], |_| {
            let steps = || Err(io::ErrorKind::Other.into());
            forget_beside_steps(|| ties_went.set(true), steps)
        });
        assert!(refused.unwrap_err().contains("folder-traces-not-deleted"));
        assert!(ties_went.get());
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "dev/blog", "work/tool"]);
    }

    #[test]
    fn clearing_all_takes_what_tickets_changed_and_the_agents_steps_each_by_itself() {
        let folder = TestFolder::plain("chosen-projects-clear");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        let ties_went = std::cell::Cell::new(false);
        let steps = || Err(io::ErrorKind::Other.into());
        let refused = clear_all(&desk, || ties_went.set(true), steps).unwrap_err();
        assert!(refused.contains("folder-traces-not-deleted"), "{refused}");
        assert!(ties_went.take(), "the steps that stay do not keep them");
        assert_eq!(desk.reopen(&folder.join("dev")), Ok(()), "still listed");

        let steps_went = std::cell::Cell::new(false);
        let steps = || {
            steps_went.set(true);
            Ok(())
        };
        assert_eq!(clear_all(&desk, || ties_went.set(true), steps), Ok(()));
        assert!(ties_went.get() && steps_went.get());
        drop(scope);
        assert!(granted(&folder).is_empty());
    }

    /// The steps are what a person takes an agent's work back by, so they stay as long as the folders do.
    #[test]
    fn clearing_all_keeps_the_agents_steps_where_the_list_cannot_be_written() {
        use confined_files::fault_points::{Fault, FaultRun};
        let folder = TestFolder::plain("chosen-projects-clear-unwritten");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        let alone = folder.join("alone");
        std::fs::create_dir_all(&alone).unwrap();
        picked_alone(&alone);
        crate::location::opened(&alone, Some(&alone));
        for list in ["records", "grants"] {
            let steps_went = std::cell::Cell::new(false);
            let steps = || {
                steps_went.set(true);
                Ok(())
            };
            let full_disk = FaultRun::under(&folder.join(list), 0, Fault::Fails);
            let refused = clear_all(&desk, || {}, steps).unwrap_err();
            drop(full_disk);
            assert!(
                refused.contains("folder-list-not-saved"),
                "{list}: {refused}"
            );
            assert!(!steps_went.get(), "{list}");
            assert_eq!(desk.reopen(&folder.join("dev")), Ok(()), "{list}");
        }
        let steps = || Err(io::ErrorKind::Other.into());
        clear_all(&desk, || {}, steps).unwrap_err();
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "dev/blog", "work/tool"]);
        let _next = launch(&folder);
        assert!(is_vault_granted(&alone));
    }

    #[test]
    fn everything_forgotten_leaves_no_choice() {
        let folder = TestFolder::plain("chosen-projects-none");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        assert_eq!(forget_everything(&desk, || Ok(())), Ok(()));
        drop(scope);
        assert!(granted(&folder).is_empty());
        for picked in ["dev", "work"] {
            assert!(desk.reopen(&folder.join(picked)).is_err(), "{picked}");
        }
    }

    #[test]
    fn what_was_left_out_is_granted_neither_now_nor_after_a_restart() {
        let folder = TestFolder::plain("chosen-projects-left-out");
        // The picked folder became a repository, and a part of one was added by hand.
        find_repositories_with(|path| path.ancestors().nth(1).map(Path::to_path_buf));
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        std::fs::create_dir_all(folder.join("mono/packages/pay")).unwrap();
        desk.add(&folder.join("mono/packages/pay")).unwrap();
        desk.open(&[folder.join("mono/packages/pay")].into())
            .unwrap();
        let refuse = || {
            for left_out in [
                "dev",
                "dev/secret",
                "mono",
                "mono/packages/other",
                "work/site",
            ] {
                assert!(!is_source_granted(&folder.join(left_out)), "{left_out}");
                assert!(!is_vault_granted(&folder.join(left_out)), "{left_out}");
            }
            assert!(is_vault_granted(&folder.join("mono/packages/pay")));
        };
        refuse();
        drop(scope);
        let _next = launch(&folder);
        refuse();
    }

    #[test]
    fn a_project_with_a_row_of_its_own_outlives_the_picked_folder_and_goes_with_that_row() {
        let folder = TestFolder::plain("chosen-projects-own-row");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        let [dev, shop] = ["dev", "dev/shop"].map(|name| said(&folder.join(name)));
        // Its own row goes first: the picked folder has it open still, so nothing of it is deleted.
        let nothing_deleted = |_: &Path| -> io::Result<()> { panic!("deleted") };
        assert_eq!(
            forget(&desk, &shop, std::slice::from_ref(&dev), nothing_deleted),
            Ok(())
        );
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "dev/blog", "work/tool"]);

        let (scope, desk) = launch(&folder);
        assert_eq!(
            forget(&desk, &dev, std::slice::from_ref(&shop), |_| Ok(())),
            Ok(())
        );
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "work/tool"]);

        let (scope, desk) = launch(&folder);
        assert_eq!(forget(&desk, &shop, &[], |_| Ok(())), Ok(()));
        drop(scope);
        assert_eq!(granted(&folder), ["work/tool"]);
    }

    #[test]
    fn what_atlas_keeps_of_a_project_whose_disk_is_away_goes_with_the_folder() {
        let folder = TestFolder::plain("chosen-projects-away");
        let scope = grants_of(&folder);
        opened(&folder);
        drop(scope);
        std::fs::rename(folder.join("dev"), folder.join("away")).unwrap();
        let (_scope, desk) = launch(&folder);
        let deleted = std::cell::RefCell::new(Vec::new());
        let dev = said(&folder.join("dev"));
        let forgotten = forget(&desk, &dev, &[], |root| {
            deleted.borrow_mut().push(root.to_path_buf());
            Ok(())
        });
        assert_eq!(forgotten, Ok(()));
        for project in ["dev/shop", "dev/blog"] {
            assert!(
                deleted.borrow().contains(&folder.join(project)),
                "{project}"
            );
        }
    }

    #[test]
    fn a_folder_that_a_newer_atlas_s_record_names_stays_on_the_list() {
        let folder = TestFolder::plain("chosen-projects-newer");
        let _scope = grants_of(&folder);
        let desk = opened(&folder);
        let record = folder.join("records/chosen-projects.json");
        let text = std::fs::read_to_string(&record).unwrap();
        std::fs::write(&record, text.replace("\"format\":1", "\"format\":2")).unwrap();
        let refused = forget(&desk, &said(&folder.join("dev")), &[], |_| Ok(()));
        assert!(refused.unwrap_err().starts_with("folder-list-newer"));
        assert!(
            forget_everything(&desk, || Ok(()))
                .unwrap_err()
                .starts_with("folder-list-newer")
        );
    }

    fn plant(folder: &TestFolder, project: &str) {
        let git = folder.join(project).join(".git");
        std::fs::create_dir_all(&git).unwrap();
        std::fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
    }

    /// Opened alone, as by a pick of the folder itself.
    fn picked_alone(place: &Path) {
        crate::grants::grant_vault_root(place);
    }

    #[test]
    fn a_row_above_a_picked_folder_records_neither_the_folder_nor_its_projects() {
        let folder = TestFolder::plain("chosen-projects-below-a-row");
        let scope = grants_of(&folder);
        plant(&folder, "home/dev/secret");
        plant(&folder, "home/dev/shop");
        picked_alone(&folder.join("home"));
        let desk = opened(&folder);
        open(&desk, &folder, "home/dev", &["home/dev/shop"]);
        let [home, dev] = ["home", "home/dev"].map(|name| said(&folder.join(name)));
        let rows = std::slice::from_ref(&dev);
        assert_eq!(forget(&desk, &home, rows, |_| Ok(())), Ok(()));
        drop(scope);
        let (scope, desk) = launch(&folder);
        assert!(is_vault_granted(&folder.join("home/dev/shop")));
        for left_out in ["home", "home/dev", "home/dev/secret"] {
            assert!(!is_vault_granted(&folder.join(left_out)), "{left_out}");
        }
        assert_eq!(forget(&desk, &dev, &[], |_| Ok(())), Ok(()));
        drop(scope);
        let _next = launch(&folder);
        assert!(!is_vault_granted(&folder.join("home/dev/shop")));
    }

    #[test]
    fn a_project_s_own_grant_goes_with_its_own_row() {
        let folder = TestFolder::plain("chosen-projects-twice");
        let scope = grants_of(&folder);
        plant(&folder, "dev/shop");
        picked_alone(&folder.join("dev/shop"));
        let desk = opened(&folder);
        let [dev, shop] = ["dev", "dev/shop"].map(|name| said(&folder.join(name)));
        let kept = |_: &Path| -> io::Result<()> { panic!("deleted") };
        let shop_folder = folder.join("dev/shop");
        let in_shop = crate::FoldersInUse::since(crate::ListMoment::now(), &shop_folder, None);
        assert_eq!(
            forget(&desk, &shop, std::slice::from_ref(&dev), kept),
            Ok(())
        );
        assert!(!in_shop.one_left_the_list(), "the choice still lists it");
        assert!(in_shop.off_the_list().is_none());
        drop(scope);
        // Without the choices, nothing grants it any more.
        let scope = grants_of(&folder);
        assert!(!is_vault_granted(&folder.join("dev/shop")));
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "dev/blog", "work/tool"]);
    }

    #[test]
    fn a_map_with_a_row_of_its_own_in_a_project_keeps_its_grant_when_the_folder_goes() {
        let folder = TestFolder::plain("chosen-projects-map-row");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        std::fs::create_dir_all(folder.join("dev/shop/atlas")).unwrap();
        let [dev, map] = ["dev", "dev/shop/atlas"].map(|name| said(&folder.join(name)));
        assert_eq!(forget(&desk, &dev, &[map], |_| Ok(())), Ok(()));
        drop(scope);
        let _next = launch(&folder);
        assert!(is_vault_granted(&folder.join("dev/shop/atlas")));
        assert!(!is_vault_granted(&folder.join("dev/shop")));
    }

    #[test]
    fn what_atlas_keeps_by_the_old_place_of_a_project_goes_too_unless_a_row_is_there() {
        for has_a_row in [false, true] {
            let folder = TestFolder::plain("chosen-projects-old-place");
            let _scope = grants_of(&folder);
            let desk = opened(&folder);
            let [dev, shop] = ["dev", "dev/shop"].map(|name| said(&folder.join(name)));
            std::fs::rename(folder.join("dev/shop"), folder.join("shop2")).unwrap();
            desk.reopen(&folder.join("dev")).unwrap();
            desk.show_place(&shop, &folder.join("shop2")).unwrap();
            desk.follow_shown(&shop).unwrap();
            plant(&folder, "dev/shop");
            let deleted = std::cell::RefCell::new(Vec::new());
            let rows: Vec<String> = has_a_row.then(|| shop.clone()).into_iter().collect();
            let forgotten = forget(&desk, &dev, &rows, |root| {
                deleted.borrow_mut().push(root.to_path_buf());
                Ok(())
            });
            assert_eq!(forgotten, Ok(()));
            assert!(deleted.borrow().contains(&folder.join("shop2")));
            let is_deleted = deleted.borrow().contains(&folder.join("dev/shop"));
            assert_eq!(is_deleted, !has_a_row);
        }
    }

    #[test]
    fn a_look_does_not_outlive_a_folder_whose_record_is_damaged() {
        let folder = TestFolder::plain("chosen-projects-damaged");
        let _scope = grants_of(&folder);
        let desk = opened(&folder);
        std::fs::write(folder.join("records/chosen-projects.json"), "{").unwrap();
        let refused = forget(&desk, &said(&folder.join("dev")), &[], |_| Ok(()));
        assert!(refused.unwrap_err().starts_with(PERMISSION_NOT_FOUND));
        assert!(desk.open(&[folder.join("dev/blog")].into()).is_err());
        assert!(granted(&folder).is_empty());
    }

    #[test]
    fn a_row_is_not_recorded_where_nobody_can_tell_whether_its_projects_were_chosen() {
        let newer = |text: &str| text.replace("\"format\":1", "\"format\":2");
        let damaged = |_: &str| "{".to_string();
        let changes: [&dyn Fn(&str) -> String; 2] = [&newer, &damaged];
        for change in changes {
            let folder = TestFolder::plain("chosen-projects-unknown");
            let scope = grants_of(&folder);
            plant(&folder, "home/dev/secret");
            plant(&folder, "home/dev/shop");
            picked_alone(&folder.join("home"));
            let desk = opened(&folder);
            open(&desk, &folder, "home/dev", &["home/dev/shop"]);
            let record = folder.join("records/chosen-projects.json");
            let text = std::fs::read_to_string(&record).unwrap();
            std::fs::write(&record, change(&text)).unwrap();
            let [home, dev, work] = ["home", "home/dev", "work"].map(|one| said(&folder.join(one)));
            // An unrelated row first, which writes the record anew where it is damaged.
            let _ = forget(&desk, &said(&folder.join("records")), &[], |_| Ok(()));
            assert_eq!(forget(&desk, &home, &[dev, work], |_| Ok(())), Ok(()));
            drop(scope);
            let _next = launch(&folder);
            assert!(!is_vault_granted(&folder.join("home/dev/secret")));
        }
    }

    #[test]
    fn what_atlas_keeps_of_a_project_s_map_goes_with_the_folder() {
        let folder = TestFolder::plain("chosen-projects-maps");
        let _scope = grants_of(&folder);
        let desk = opened(&folder);
        for map in ["dev/shop/atlas", "dev/blog/docs/ontology"] {
            std::fs::create_dir_all(folder.join(map)).unwrap();
        }
        let deleted = std::cell::RefCell::new(Vec::new());
        let blog = said(&folder.join("dev/blog/docs/ontology"));
        let forgotten = forget(&desk, &said(&folder.join("dev")), &[blog], |root| {
            deleted.borrow_mut().push(root.to_path_buf());
            Ok(())
        });
        assert_eq!(forgotten, Ok(()));
        assert!(deleted.borrow().contains(&folder.join("dev/shop/atlas")));
        assert!(!(deleted.borrow()).contains(&folder.join("dev/blog/docs/ontology")));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_at_a_project_s_place_takes_nothing_of_the_folder_it_leads_to() {
        let folder = TestFolder::plain("chosen-projects-link");
        let scope = grants_of(&folder);
        std::fs::create_dir_all(folder.join("notes/atlas")).unwrap();
        picked_alone(&folder.join("notes"));
        let desk = opened(&folder);
        std::fs::remove_dir_all(folder.join("dev/blog")).unwrap();
        std::os::unix::fs::symlink(folder.join("notes"), folder.join("dev/blog")).unwrap();
        let deleted = std::cell::RefCell::new(Vec::new());
        let row = said(&folder.join("notes/atlas"));
        let forgotten = forget(&desk, &said(&folder.join("dev")), &[row], |root| {
            deleted.borrow_mut().push(place_of(root));
            Ok(())
        });
        assert_eq!(forgotten, Ok(()));
        let notes = folder.join("notes");
        assert!(
            deleted
                .borrow()
                .iter()
                .all(|root| !root.starts_with(&notes))
        );
        drop(scope);
        let _next = launch(&folder);
        assert!(is_vault_granted(&notes));
    }

    #[test]
    fn a_picked_folder_inside_a_folder_opened_alone_takes_nothing_of_it() {
        // The first map reads the folder's code, the second reads none.
        for map in ["mono/atlas", "mono/notes"] {
            let folder = TestFolder::plain("chosen-projects-inside");
            let scope = grants_of(&folder);
            plant(&folder, "mono/apps/x");
            plant(&folder, "mono/apps/y");
            std::fs::create_dir_all(folder.join(map)).unwrap();
            picked_alone(&folder.join("mono"));
            let desk = opened(&folder);
            open(&desk, &folder, "mono/apps", &["mono/apps/x"]);
            let [row, apps] = [map, "mono/apps"].map(|name| said(&folder.join(name)));
            assert_eq!(forget(&desk, &apps, &[row], |_| Ok(())), Ok(()));
            drop(scope);
            let _next = launch(&folder);
            assert!(is_vault_granted(&folder.join("mono")), "{map}");
        }
    }

    #[test]
    fn a_picked_folder_in_a_leaving_project_is_not_recorded_where_its_choice_was_lost() {
        let folder = TestFolder::plain("chosen-projects-lost-inside");
        let scope = grants_of(&folder);
        plant(&folder, "home/a/sub/one");
        plant(&folder, "home/a/sub/secret");
        let desk = opened(&folder);
        open(&desk, &folder, "home/a/sub", &["home/a/sub/one"]);
        plant(&folder, "home/a");
        std::fs::write(folder.join("records/chosen-projects.json"), "{").unwrap();
        drop(scope);
        let (scope, desk) = launch(&folder);
        desk.begin(&folder.join("home"));
        looked(&desk);
        desk.add(&folder.join("home/a")).unwrap();
        desk.open(&[folder.join("home/a")].into()).unwrap();
        let [home, sub] = ["home", "home/a/sub"].map(|name| said(&folder.join(name)));
        assert_eq!(forget(&desk, &home, &[sub], |_| Ok(())), Ok(()));
        drop(scope);
        let _next = launch(&folder);
        assert!(!is_vault_granted(&folder.join("home/a/sub/secret")));
    }

    #[test]
    fn a_project_opened_alone_before_keeps_its_code_while_its_map_has_a_row() {
        let folder = TestFolder::plain("chosen-projects-own-code");
        let scope = grants_of(&folder);
        std::fs::create_dir_all(folder.join("dev/plain/atlas")).unwrap();
        std::fs::write(folder.join("dev/plain/package.json"), "{}").unwrap();
        picked_alone(&folder.join("dev/plain"));
        let desk = opened(&folder);
        open(&desk, &folder, "dev", &["dev/plain"]);
        let [dev, map] = ["dev", "dev/plain/atlas"].map(|name| said(&folder.join(name)));
        assert_eq!(forget(&desk, &dev, &[map], |_| Ok(())), Ok(()));
        drop(scope);
        let _next = launch(&folder);
        assert!(is_vault_granted(&folder.join("dev/plain")));
        assert!(!is_vault_granted(&folder.join("dev")));
    }

    /// Asks what taking `removed` off `listed` takes, takes it, and has the next launch show that each
    /// of `code` is lost to it as it was told.
    fn told_and_taken(
        folder: &TestFolder,
        desk: &Desk,
        listed: &[&str],
        removed: &str,
    ) -> serde_json::Value {
        let said_of = |one: &str| said(&folder.join(one));
        let rows: Vec<String> = listed.iter().map(|one| said_of(one)).collect();
        let budget = atlas_contract::Budget::of(Duration::from_secs(60));
        let gone = [said_of(removed)];
        let Ok(told) = crate::removal::tell(&rows, &[&gone], desk.chosen(), &budget) else {
            panic!("the lists can be read");
        };
        let staying: Vec<String> = rows.into_iter().filter(|row| *row != gone[0]).collect();
        assert_eq!(forget(desk, &gone[0], &staying, |_| Ok(())), Ok(()));
        serde_json::to_value(told).unwrap()
    }

    #[test]
    fn a_map_that_stays_is_told_to_lose_the_code_its_folder_s_choice_granted() {
        let folder = TestFolder::plain("chosen-projects-told");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        std::fs::create_dir_all(folder.join("dev/shop/atlas")).unwrap();
        let told = told_and_taken(&folder, &desk, &["dev", "dev/shop/atlas"], "dev");
        let map = said(&folder.join("dev/shop/atlas"));
        assert_eq!(told["removals"][0]["maps"], serde_json::json!([map]));
        // Nothing on the list stands for `work`, whose project a launch would open all the same.
        assert_eq!(told["unlisted"], 1);
        drop(scope);
        let _next = launch(&folder);
        assert!(is_vault_granted(&folder.join("dev/shop/atlas")));
        assert!(!is_source_granted(&folder.join("dev/shop")));
    }

    #[test]
    fn chats_end_with_the_projects_of_a_picked_folder_also_in_the_app_s_own() {
        for (is_own, has_a_row) in [(false, false), (false, true), (true, false), (true, true)] {
            let folder = TestFolder::plain("chosen-projects-chats");
            let _scope = grants_of(&folder);
            let [map, code, inside] =
                ["map", "dev/shop/api", "dev/shop/atlas"].map(|name| folder.join(name));
            for made in [&map.join(".ontology-atlas"), &code, &inside] {
                std::fs::create_dir_all(made).unwrap();
            }
            let binding = serde_json::json!({ "contractVersion": 1, "bindings": [{
                "projectSlug": "shop", "sourceId": "any", "rootPath": code, "kind": "folder",
                "boundAt": "2026-12-24T00:00:00.000Z",
            }] });
            let kept = map.join(".ontology-atlas/project-sources.json");
            std::fs::write(kept, binding.to_string()).unwrap();
            picked_alone(&map);
            if is_own {
                crate::grants::grant_app_container(&folder.join("dev"));
            }
            let desk = opened(&folder);
            let since = || {
                crate::FoldersInUse::since(
                    crate::ListMoment::now(),
                    &map,
                    crate::code_read_by(&map),
                )
            };
            let (on_map, in_code) = (
                since(),
                crate::FoldersInUse::since(crate::ListMoment::now(), &code, None),
            );
            let rows: &[&str] = if has_a_row {
                &["map", "dev", "dev/shop/atlas"]
            } else {
                &["map", "dev"]
            };
            let told = told_and_taken(&folder, &desk, rows, "dev");
            let field = if is_own { "pausedMaps" } else { "maps" };
            let named = told["removals"][0][field].as_array().unwrap();
            assert!(named.contains(&serde_json::json!(map)), "{is_own} {told}");
            assert!(on_map.one_left_the_list() && in_code.one_left_the_list());
            assert!(since().off_the_list().is_some(), "{is_own} {has_a_row}");
        }
    }

    #[test]
    fn a_project_that_its_folder_has_open_is_told_to_lose_nothing_with_its_own_row() {
        let folder = TestFolder::plain("chosen-projects-told-own");
        let scope = grants_of(&folder);
        std::fs::create_dir_all(folder.join("dev/shop/atlas")).unwrap();
        plant(&folder, "dev/shop");
        picked_alone(&folder.join("dev/shop"));
        let desk = opened(&folder);
        let told = told_and_taken(&folder, &desk, &["dev", "dev/shop/atlas"], "dev/shop/atlas");
        assert_eq!(
            told["removals"][0],
            serde_json::json!({ "maps": [], "pausedMaps": [], "codeFolders": [], "unchecked": false })
        );
        drop(scope);
        let _next = launch(&folder);
        assert!(is_vault_granted(&folder.join("dev/shop")));
    }

    #[test]
    fn a_damaged_record_is_forgotten_with_every_folder() {
        let folder = TestFolder::plain("chosen-projects-anew");
        let _scope = grants_of(&folder);
        let desk = opened(&folder);
        let record = folder.join("records/chosen-projects.json");
        std::fs::write(&record, "{").unwrap();
        open(&desk, &folder, "dev", &["dev/shop"]);
        let is_marked = || {
            std::fs::read_to_string(&record)
                .unwrap()
                .contains("\"hasLostSome\":true")
        };
        assert!(is_marked());
        desk.forget_every(|| Ok(())).unwrap();
        open(&desk, &folder, "dev", &["dev/shop"]);
        assert!(!is_marked());
    }
}
