use std::fs;

use act_door::{CatalogueBuilder, Door};
use atlas_contract::FailureCode;
use serde_json::json;
use started_work::SettingNotKept;

use super::{NewTaskSettingsStartOver, NewTaskSettingsStartOverFailure};
use crate::act_crash_tests::Scene;
use crate::compositions::new_tasks::operations::new_task_setting_keep::tests::{Desk, prefix};

const FILE: &str = "records/project-settings.json";

pub(crate) fn start_over_scene(door: Door) -> Scene {
    let desk = Desk::new();
    fs::write(desk.at(FILE), "{").unwrap();
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<NewTaskSettingsStartOver>(desk.work.clone());
    Scene {
        catalogue,
        input: json!({}),
        flips: desk.at(FILE),
        keeps: Box::new(desk),
    }
}

#[test]
fn new_task_settings_start_over_moves_a_damaged_file_alone() {
    let desk = Desk::new();
    assert_eq!(desk.work.start_settings_over(), Ok(false));
    desk.keep("shop", &prefix("fix/")).unwrap();
    let whole = fs::read_to_string(desk.at(FILE)).unwrap();
    assert_eq!(desk.work.start_settings_over(), Ok(false));
    assert_eq!(fs::read_to_string(desk.at(FILE)).unwrap(), whole);

    for text in ["{", "["] {
        fs::write(desk.at(FILE), text).unwrap();
        assert_eq!(desk.work.start_settings_over(), Ok(true));
        assert!(!desk.at(FILE).exists());
    }
    let copies = fs::read_dir(desk.at("records")).unwrap();
    let mut copies: Vec<_> = copies
        .map(|copy| fs::read_to_string(copy.unwrap().path()).unwrap())
        .collect();
    copies.sort();
    assert_eq!(copies, ["[", "{"], "no copy is written over");
    desk.keep("shop", &prefix("fix/")).unwrap();
}

#[test]
fn new_task_settings_start_over_has_a_test_for_each_failure() {
    let desk = Desk::new();
    let newer = r#"{"format":2}"#;
    fs::write(desk.at(FILE), newer).unwrap();
    let refused = desk.work.start_settings_over();
    assert_eq!(refused, Err(SettingNotKept::FileUnread));
    assert_eq!(fs::read_to_string(desk.at(FILE)).unwrap(), newer);
    let codes = [
        NewTaskSettingsStartOverFailure::FileUnread,
        NewTaskSettingsStartOverFailure::NotSaved,
    ];
    assert_eq!(
        codes.map(|why| why.code()),
        [
            "new-task-settings-start-over-file-unread",
            "new-task-settings-start-over-not-saved"
        ]
    );
}
