//! What a picked folder of several projects takes with it when it leaves the app's list: what Atlas
//! keeps of the projects that were opened from it, and the choice itself, which is what grants them.

use std::io;
use std::path::Path;

use folder_projects::{Desk, NotForgotten};

use super::grants::{keep_chosen_project, place_of};
use super::index::{Known, PERMISSION_NOT_FOUND, forget_every_grant, forget_folder};
use crate::coded_error::coded;

/// As [`forget_folder`]. What a picked folder still has open stays, whichever row goes. A project of
/// the folder that leaves with a row of its own is granted by that row from then on. When one could not
/// be taken, the choice stays, and with it the row to try again by.
pub(super) fn forget(
    desk: &Desk,
    root_path: &str,
    listed: Vec<String>,
    forget_history: impl Fn(&Path) -> io::Result<()>,
) -> Result<(), String> {
    let said = |path: &Path| path.to_string_lossy().into_owned();
    let taken = desk.forget(Path::new(root_path), |leaving| {
        let mut staying = listed.clone();
        staying.extend(leaving.elsewhere.iter().map(|path| said(path)));
        let Some(projects) = &leaving.projects else {
            return forget_folder(root_path, staying, Known::ByItsGrant, &forget_history);
        };
        for project in projects {
            let has_a_row = |row: &String| place_of(Path::new(row)) == place_of(project);
            if listed.iter().any(has_a_row) {
                keep_chosen_project(project);
                continue;
            }
            let staying = staying.clone();
            forget_folder(&said(project), staying, Known::Chosen, &forget_history)?;
        }
        // Only its projects were granted, unless the person also opened it as one.
        let itself = forget_folder(root_path, staying, Known::ByItsGrant, &forget_history);
        itself.or_else(|why| {
            let was_not_granted = why.starts_with(PERMISSION_NOT_FOUND);
            was_not_granted.then_some(()).ok_or(why)
        })
    });
    taken.map_err(refusal)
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
        assert_eq!(forget(&desk, &dev, staying, |_| Ok(())), Ok(()));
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
        let refused = forget(
            &desk,
            &dev,
            Vec::new(),
            |_| Err(io::ErrorKind::Other.into()),
        );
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
            forget(&desk, &shop, vec![dev.clone()], nothing_deleted),
            Ok(())
        );
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "dev/blog", "work/tool"]);

        let (scope, desk) = launch(&folder);
        assert_eq!(forget(&desk, &dev, vec![shop.clone()], |_| Ok(())), Ok(()));
        drop(scope);
        assert_eq!(granted(&folder), ["dev/shop", "work/tool"]);

        let (scope, desk) = launch(&folder);
        assert_eq!(forget(&desk, &shop, Vec::new(), |_| Ok(())), Ok(()));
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
        let forgotten = forget(&desk, &dev, Vec::new(), |root| {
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
        let refused = forget(&desk, &said(&folder.join("dev")), Vec::new(), |_| Ok(()));
        assert!(refused.unwrap_err().starts_with("folder-list-newer"));
        assert!(
            forget_everything(&desk)
                .unwrap_err()
                .starts_with("folder-list-newer")
        );
    }
}
