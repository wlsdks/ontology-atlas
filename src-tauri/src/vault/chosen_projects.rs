//! What a picked folder of several projects takes with it when it leaves the app's list: the projects
//! that were opened from it, which are granted one by one, and the choice itself.

use std::io;
use std::path::Path;

use folder_projects::Desk;

use super::index::{PERMISSION_NOT_FOUND, forget_every_grant, forget_folder};

/// As [`forget_folder`]. A project with a row of its own, or that another picked folder has open too,
/// keeps its grant. When one could not be taken, the choice stays, and with it the row to try again by.
pub(super) fn forget(
    desk: &Desk,
    root_path: &str,
    mut staying: Vec<String>,
    forget_history: impl Fn(&Path) -> io::Result<()>,
) -> Result<(), String> {
    let folder = Path::new(root_path);
    let Some(from) = desk.opened_from(folder).map_err(not_saved)? else {
        return forget_folder(root_path, staying, forget_history);
    };
    let said = |path: &Path| path.to_string_lossy().into_owned();
    staying.extend(from.elsewhere.iter().map(|path| said(path)));
    for project in &from.projects {
        let taken = forget_folder(&said(project), staying.clone(), &forget_history);
        unless_not_granted(taken)?;
    }
    desk.forget(Some(folder)).map_err(not_saved)?;
    // Only its projects were granted, unless the person also opened it as one.
    unless_not_granted(forget_folder(root_path, staying, forget_history))
}

pub(super) fn forget_everything(desk: &Desk) -> Result<(), String> {
    desk.forget(None).map_err(not_saved)?;
    forget_every_grant()
}

fn unless_not_granted(taken: Result<(), String>) -> Result<(), String> {
    taken.or_else(|why| {
        if why.starts_with(PERMISSION_NOT_FOUND) {
            Ok(())
        } else {
            Err(why)
        }
    })
}

fn not_saved(why: impl std::fmt::Display) -> String {
    crate::coded_error::coded("folder-list-not-saved", why)
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use folder_projects::Needs;

    use super::*;
    use crate::test_folder::TestFolder;
    use crate::vault::{EnforcedScope, GrantedVault, allow_chosen_projects};

    /// `dev` with two projects, both opened, and `work` that holds one of its own.
    fn opened(folder: &TestFolder) -> Desk {
        for project in ["dev/shop", "dev/blog", "work/tool", "work/site"] {
            let git = folder.join(project).join(".git");
            std::fs::create_dir_all(&git).unwrap();
            std::fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        }
        std::fs::create_dir_all(folder.join("records")).unwrap();
        let desk = Desk::new(Needs {
            home: || None,
            allow: allow_chosen_projects,
        });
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

    /// A launch with the records of the one before it.
    fn launch(folder: &TestFolder) -> EnforcedScope {
        let records = folder.join("grants");
        std::fs::create_dir_all(&records).unwrap();
        let [vaults, sources] = ["vaults.json", "sources.json"].map(|name| records.join(name));
        EnforcedScope::restoring(&vaults, &sources)
    }

    /// What the next launch grants, as a grant that is taken lasts until Atlas quits.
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
        let scope = launch(&folder);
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
        let scope = launch(&folder);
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
        let scope = launch(&folder);
        let desk = opened(&folder);
        assert_eq!(forget_everything(&desk), Ok(()));
        drop(scope);
        assert!(granted(&folder).is_empty());
        for picked in ["dev", "work"] {
            assert!(desk.reopen(&folder.join(picked)).is_err(), "{picked}");
        }
    }
}
