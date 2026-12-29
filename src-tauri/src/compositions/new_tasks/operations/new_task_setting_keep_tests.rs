use std::fs;
use std::path::{Path, PathBuf};

use act_door::{CatalogueBuilder, Door, Offered, Performs};
use agent_accounts::Accounts;
use atlas_contract::{Budget, FailureCode, Halt};
use serde_json::{Value, json};
use started_work::{SettingNotKept, SettingsFile, StartedWork};
use terminal_host::{SignIns, Terminals};

use super::{NewTaskSettingKeep, NewTaskSettingKeepFailure, NewTaskSettingKeepInput};
use crate::act_crash_tests::Scene;
use crate::test_folder::TestFolder;

/// Repositories `shop` and `other` with a branch `develop`, and where their settings are kept.
pub(crate) struct Desk {
    pub(crate) root: TestFolder,
    pub(crate) work: StartedWork,
}

impl Desk {
    pub(crate) fn new() -> Self {
        let root = TestFolder::plain("new-tasks");
        for name in ["home", "trees", "records"] {
            fs::create_dir(root.join(name)).unwrap();
        }
        for name in ["shop", "other"] {
            let folder = root.join(name);
            test_git_settings::repository(&folder, &test_git_settings::TESTER);
            for args in [
                &["commit", "-q", "--allow-empty", "-m", "one"][..],
                &["branch", "develop"],
            ] {
                git(&folder, args);
            }
        }
        let host = Terminals::for_account("tester", &root.join("home"), Path::new("/bin/sh"));
        let settings = started_work::Settings {
            is_granted: |folder| !folder.ends_with("not-granted"),
            environment: || std::env::vars_os().collect(),
            ..crate::STARTED_WORK
        };
        let work = StartedWork::new(settings, host, Accounts::default(), SignIns::default());
        work.keep_settings_in(&root.join("records"));
        work.keep_rules_in(&root.join("records"));
        Self { root, work }
    }

    pub(crate) fn at(&self, name: &str) -> PathBuf {
        self.root.join(name)
    }

    fn asked(&self, name: &str, setting: &Value) -> Value {
        json!({ "repositoryPath": self.at(name), "setting": setting })
    }

    fn offer(
        &self,
        name: &str,
        setting: &Value,
    ) -> Result<started_work::SettingChange, &'static str> {
        let input: NewTaskSettingKeepInput =
            serde_json::from_value(self.asked(name, setting)).unwrap();
        let budget = Budget::of(std::time::Duration::from_secs(10));
        let offered = Performs::<NewTaskSettingKeep>::offer(&self.work, input, &budget);
        match offered {
            Ok(Offered { mut targets, .. }) => Ok(targets.remove(0).0),
            Err(Halt::Refused(why)) => Err(why.code()),
            Err(Halt::Late) => panic!("it was late"),
        }
    }

    pub(crate) fn keep(&self, name: &str, setting: &Value) -> Result<(), &'static str> {
        let change = self.offer(name, setting)?;
        let kept = self.work.keep_setting(&change);
        kept.map(drop)
            .map_err(|why| NewTaskSettingKeepFailure(why).code())
    }

    fn look(&self, change: &started_work::SettingChange) -> Result<SettingsFile, &'static str> {
        Performs::<NewTaskSettingKeep>::look(&self.work, change).map_err(|why| why.code())
    }
}

fn git(folder: &Path, args: &[&str]) {
    let ended = std::process::Command::new("git")
        .args(args)
        .current_dir(folder)
        .status();
    assert!(ended.unwrap().success(), "git {args:?}");
}

pub(crate) fn starts_at(reference: &str) -> Value {
    json!({ "kind": "starting-point", "to": { "kind": "branch", "reference": reference } })
}

pub(crate) fn prefix(to: &str) -> Value {
    json!({ "kind": "prefix", "to": to })
}

pub(crate) fn keep_scene(door: Door) -> Scene {
    let desk = Desk::new();
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<NewTaskSettingKeep>(desk.work.clone());
    Scene {
        catalogue,
        input: desk.asked("shop", &prefix("fix/")),
        flips: desk.at("records/project-settings.json"),
        keeps: Box::new(desk),
    }
}

#[test]
fn new_task_setting_keep_changes_nothing_that_is_gone_since_the_offer() {
    let desk = Desk::new();
    let branch = desk
        .offer("shop", &starts_at("refs/heads/develop"))
        .unwrap();
    assert!(matches!(desk.look(&branch), Ok(SettingsFile::Read)));
    // Over a damaged file a press would mean something else.
    fs::write(desk.at("records/project-settings.json"), "{").unwrap();
    assert!(matches!(desk.look(&branch), Ok(SettingsFile::Damaged)));
    git(&desk.at("shop"), &["branch", "-D", "develop"]);
    assert!(matches!(
        desk.look(&branch),
        Err("new-task-setting-branch-gone")
    ));

    let picked = desk.work.pick_place(&desk.at("shop"), &desk.at("trees"));
    let picked = json!({ "kind": "picked", "id": picked.unwrap().id });
    let place = json!({ "kind": "place", "to": picked });
    let place = desk.offer("shop", &place).unwrap();
    fs::remove_dir(desk.at("trees")).unwrap();
    assert!(matches!(
        desk.look(&place),
        Err("new-task-setting-place-unusable")
    ));
}

#[test]
fn new_task_setting_keep_has_a_test_for_each_failure() {
    let desk = Desk::new();
    let nothing = json!({ "kind": "undo", "id": "nothing" });
    let picked = json!({ "kind": "place", "to": { "kind": "picked", "id": "/trees" } });
    for (name, setting, code) in [
        ("not-granted", prefix("fix/"), "new-task-setting-no-project"),
        ("shop", prefix("x.."), "new-task-setting-prefix-refused"),
        (
            "shop",
            starts_at("refs/heads/nowhere"),
            "new-task-setting-branch-gone",
        ),
        ("shop", nothing, "new-task-setting-no-such-choice"),
        ("shop", picked, "new-task-setting-no-such-choice"),
    ] {
        assert_eq!(desk.keep(name, &setting), Err(code));
    }
    let file = desk.at("records/project-settings.json");
    fs::write(&file, "{").unwrap();
    let told = desk.keep("shop", &prefix("fix/"));
    assert_eq!(told, Err("new-task-setting-file-unread"));
    fs::remove_file(&file).unwrap();
    let allow = |mode| {
        let mode = std::os::unix::fs::PermissionsExt::from_mode(mode);
        fs::set_permissions(desk.at("records"), mode).unwrap();
    };
    allow(0o555);
    let told = desk.keep("shop", &prefix("fix/"));
    allow(0o755);
    assert_eq!(told, Err("new-task-setting-not-saved"));
    let why = NewTaskSettingKeepFailure(SettingNotKept::PlaceUnusable);
    assert_eq!(why.code(), "new-task-setting-place-unusable");
}

/// The words a person typed, and the folder they picked, are no part of the act log.
#[test]
fn the_log_says_which_setting_and_never_to_what() {
    let desk = Desk::new();
    let change = desk.offer("shop", &prefix("secret-word/")).unwrap();
    let record =
        <StartedWork as Performs<NewTaskSettingKeep>>::recorded(&change, &SettingsFile::Read);
    let told = format!("{record:?}");
    assert!(
        told.contains("prefix") && !told.contains("secret-word"),
        "{told}"
    );
}
