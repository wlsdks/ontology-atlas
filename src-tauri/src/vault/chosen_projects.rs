//! What a picked folder of several projects takes with it when it leaves the app's list: what Atlas
//! keeps of the projects that were opened from it, and the choice itself, which is what grants them.

use std::io;
use std::path::{Path, PathBuf};

use folder_projects::{Desk, NotForgotten};

use super::grants::{keep_chosen_project, place_of};
use super::index::{Known, PERMISSION_NOT_FOUND, Staying, forget_every_grant, forget_folder};
use crate::coded_error::coded;

/// As [`forget_folder`]. What a picked folder still has open stays, whichever row goes. When one could
/// not be taken, the choice stays, and with it the row to try again by.
pub(super) fn forget(
    desk: &Desk,
    root_path: &str,
    rows: &[String],
    forget_history: impl Fn(&Path) -> io::Result<()>,
) -> Result<(), String> {
    let taken = desk.forget(Path::new(root_path), |leaving| {
        let staying = Staying {
            rows,
            folders_of_choices: &leaving.other_folders,
            chosen: &leaving.elsewhere,
        };
        let forget = |folder: &str, known| forget_folder(folder, &staying, known, &forget_history);
        let Some(projects) = &leaving.projects else {
            return forget(root_path, Known::ByItsGrant);
        };
        let rows: Vec<PathBuf> = rows.iter().map(|row| place_of(Path::new(row))).collect();
        for project in projects {
            keep_rows_in(project, &rows, &leaving.other_folders);
            forget(&project.to_string_lossy(), Known::Chosen)?;
        }
        for place in leaving
            .former
            .iter()
            .filter(|place| !projects.contains(place))
        {
            forget(&place.to_string_lossy(), Known::Chosen)?;
        }
        // Only its projects were granted, unless the person also opened it as one.
        forget(root_path, Known::ByItsGrant).or_else(|why| {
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

pub(super) fn forget_everything(desk: &Desk) -> Result<(), String> {
    desk.forget_every(forget_every_grant).map_err(refusal)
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
    use crate::test_folder::TestFolder;
    use crate::vault::grants::{find_repositories_with, is_source_granted, is_vault_granted};
    use crate::vault::{EnforcedScope, GrantedVault, allow_chosen_projects, may_open_project};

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

    fn open(desk: &Desk, folder: &TestFolder, picked: &str, projects: &[&str]) {
        desk.begin(&folder.join(picked));
        let began = Instant::now();
        while !desk.seen(0).is_over {
            assert!(began.elapsed() < Duration::from_secs(20));
            std::thread::sleep(Duration::from_millis(5));
        }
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
    fn a_picked_folder_takes_the_grants_of_its_projects_with_it() {
        let folder = TestFolder::canonical("chosen-projects");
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
        let folder = TestFolder::canonical("chosen-projects-kept");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        let dev = said(&folder.join("dev"));
        let refused = forget(&desk, &dev, &[], |_| Err(io::ErrorKind::Other.into()));
        assert!(refused.is_err());
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "dev/blog", "work/tool"]);
        assert_eq!(desk.reopen(&folder.join("dev")), Ok(()));
    }

    #[test]
    fn everything_forgotten_leaves_no_choice() {
        let folder = TestFolder::canonical("chosen-projects-none");
        let scope = grants_of(&folder);
        let desk = opened(&folder);
        assert_eq!(forget_everything(&desk), Ok(()));
        drop(scope);
        assert!(granted(&folder).is_empty());
        for picked in ["dev", "work"] {
            assert!(desk.reopen(&folder.join(picked)).is_err(), "{picked}");
        }
    }

    #[test]
    fn what_was_left_out_is_granted_neither_now_nor_after_a_restart() {
        let folder = TestFolder::canonical("chosen-projects-left-out");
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
        let folder = TestFolder::canonical("chosen-projects-own-row");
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
        let folder = TestFolder::canonical("chosen-projects-away");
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
        let folder = TestFolder::canonical("chosen-projects-newer");
        let _scope = grants_of(&folder);
        let desk = opened(&folder);
        let record = folder.join("records/chosen-projects.json");
        let text = std::fs::read_to_string(&record).unwrap();
        std::fs::write(&record, text.replace("\"format\":1", "\"format\":2")).unwrap();
        let refused = forget(&desk, &said(&folder.join("dev")), &[], |_| Ok(()));
        assert!(refused.unwrap_err().starts_with("folder-list-newer"));
        assert!(
            forget_everything(&desk)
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
        crate::vault::grants::grant_vault_root(place);
    }

    #[test]
    fn a_row_above_a_picked_folder_records_neither_the_folder_nor_its_projects() {
        let folder = TestFolder::canonical("chosen-projects-below-a-row");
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
        let folder = TestFolder::canonical("chosen-projects-twice");
        let scope = grants_of(&folder);
        plant(&folder, "dev/shop");
        picked_alone(&folder.join("dev/shop"));
        let desk = opened(&folder);
        let [dev, shop] = ["dev", "dev/shop"].map(|name| said(&folder.join(name)));
        let kept = |_: &Path| -> io::Result<()> { panic!("deleted") };
        assert_eq!(
            forget(&desk, &shop, std::slice::from_ref(&dev), kept),
            Ok(())
        );
        drop(scope);
        // Without the choices, nothing grants it any more.
        let scope = grants_of(&folder);
        assert!(!is_vault_granted(&folder.join("dev/shop")));
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "dev/blog", "work/tool"]);
    }

    #[test]
    fn a_map_with_a_row_of_its_own_in_a_project_keeps_its_grant_when_the_folder_goes() {
        let folder = TestFolder::canonical("chosen-projects-map-row");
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
            let folder = TestFolder::canonical("chosen-projects-old-place");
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
        let folder = TestFolder::canonical("chosen-projects-damaged");
        let _scope = grants_of(&folder);
        let desk = opened(&folder);
        std::fs::write(folder.join("records/chosen-projects.json"), "{").unwrap();
        let refused = forget(&desk, &said(&folder.join("dev")), &[], |_| Ok(()));
        assert!(refused.unwrap_err().starts_with(PERMISSION_NOT_FOUND));
        assert!(desk.open(&[folder.join("dev/blog")].into()).is_err());
        assert!(granted(&folder).is_empty());
    }
}
