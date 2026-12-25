use std::path::PathBuf;
use std::time::{Duration, Instant};

use folder_projects::{Desk, Needs};

use crate::test_folder::TestFolder;
use crate::vault::{may_open_project, open_granted};

pub(crate) fn needs() -> Needs {
    Needs {
        home: || None,
        may_open: may_open_project,
        allow: |_| {},
        allow_as_one: |_| {},
        open: open_granted,
    }
}

pub(crate) fn projects_in(folder: &TestFolder) -> (Desk, PathBuf) {
    for project in ["shop", "blog"] {
        let git = folder.join("dev").join(project).join(".git");
        std::fs::create_dir_all(&git).unwrap();
        std::fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
    }
    let desk = Desk::new(needs());
    std::fs::create_dir_all(folder.join("records")).unwrap();
    desk.keep_in(&folder.join("records"));
    desk.begin(&folder.join("dev"));
    let began = Instant::now();
    while !desk.seen(0).is_over {
        assert!(began.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
    (desk, folder.join("dev"))
}

/// The crash tests run on Unix alone.
#[cfg(unix)]
pub(crate) mod crash {
    use act_door::{CatalogueBuilder, Door};
    use serde_json::json;

    use super::projects_in;
    use crate::act_crash_tests::Scene;
    use crate::compositions::projects_folder::operations::projects_folder_change::ProjectsFolderChange;
    use crate::test_folder::TestFolder;

    pub(crate) fn change_scene(door: Door) -> Scene {
        let folder = TestFolder::canonical("projects-folder-change");
        let (desk, dev) = projects_in(&folder);
        let mut catalogue = CatalogueBuilder::with_door(door);
        catalogue.act::<ProjectsFolderChange>(desk);
        Scene {
            catalogue,
            input: json!({ "change": { "kind": "only", "paths": [dev.join("shop")] } }),
            flips: folder.join("records/chosen-projects.json"),
            keeps: Box::new(folder),
        }
    }
}
