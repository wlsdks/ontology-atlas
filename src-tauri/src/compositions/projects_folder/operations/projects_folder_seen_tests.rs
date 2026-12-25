use std::path::Path;
use std::time::{Duration, Instant};

use atlas_contract::Query;
use folder_projects::{Desk, Look, Needs, Seen};
use serde_json::json;

use super::ProjectsFolderSeen;
use crate::app_shell::projects_folder::ProjectsFolder;
use crate::test_folder::TestFolder;
use crate::vault::{EnforcedScope, GrantedSource, GrantedVault, folder_to_look_through};

fn picking() -> ProjectsFolder {
    ProjectsFolder::new(
        Desk::new(Needs {
            home: || None,
            may_open: |_| true,
            allow: |_| {},
            allow_as_one: |_| {},
            open: |_| None,
        }),
        folder_to_look_through,
    )
}

fn seen(desk: &Desk, after: u32) -> Seen {
    let asked = serde_json::from_value(json!({ "after": after })).unwrap();
    <Desk as atlas_contract::Answers<ProjectsFolderSeen>>::answer(desk, asked).unwrap()
}

fn to_the_end(desk: &Desk) -> Seen {
    let began = Instant::now();
    while !seen(desk, 0).is_over {
        assert!(began.elapsed() < Duration::from_secs(20));
        std::thread::sleep(Duration::from_millis(5));
    }
    seen(desk, 0)
}

fn two_projects() -> TestFolder {
    let folder = TestFolder::plain("projects-folder");
    for project in ["shop", "blog"] {
        let git = folder.join(project).join(".git");
        std::fs::create_dir_all(&git).unwrap();
        std::fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
    }
    folder
}

#[test]
fn projects_folder_seen_answers_what_it_is_asked() {
    let folder = two_projects();
    let picking = picking();
    let asked: <ProjectsFolderSeen as Query>::Input =
        serde_json::from_value(json!({ "after": 0 })).unwrap();
    assert_eq!(asked.after, 0);
    picking.enter(&folder.join("")).unwrap();
    let last = to_the_end(picking.desk());
    let told = serde_json::to_value(&last).unwrap();
    assert_eq!(told["look"]["kind"], "several", "{told}");
    assert_eq!(told["look"]["found"]["projects"][0]["name"], "blog");
    assert_eq!(seen(picking.desk(), last.number).look, None);
}

#[test]
fn a_look_through_a_folder_grants_nothing_in_it() {
    let folder = two_projects();
    let _scope = EnforcedScope::granting(&[]);
    let picking = picking();
    let picked = picking.enter(&folder.join("")).unwrap();
    let Some(Look::Several { found }) = to_the_end(picking.desk()).look else {
        panic!("two projects");
    };
    let shown = found.projects.iter().map(|project| project.path.clone());
    for path in shown.chain([picked]) {
        assert!(GrantedVault::named(&path).is_err(), "{path}");
        assert!(GrantedSource::named(&path).is_err(), "{path}");
    }
}

#[test]
fn a_disk_is_refused_before_it_is_looked_through() {
    let picking = picking();
    let folder = std::env::temp_dir();
    let disk: &Path = folder.ancestors().last().unwrap();
    let refused = picking.enter(disk).unwrap_err();
    assert_eq!(refused, "vault-root-rejected:filesystem-root");
    assert_eq!(seen(picking.desk(), 0).number, 0);
}
