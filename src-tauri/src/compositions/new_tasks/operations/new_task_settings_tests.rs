use std::fs;

use atlas_contract::{Budget, Fetch, Fetches};
use serde_json::{Value, json};

use super::{NewTaskSettings, NewTaskSettingsInput};
use crate::compositions::new_tasks::operations::new_task_setting_keep::tests::{
    Desk, prefix, starts_at,
};

fn told(desk: &Desk, folder: &str) -> Value {
    let asked = json!({ "repositoryPath": desk.at(folder) });
    let input: NewTaskSettingsInput = serde_json::from_value(asked).unwrap();
    let budget = Budget::of(NewTaskSettings::DEADLINE);
    let answer = Fetches::<NewTaskSettings>::fetch(&desk.work, input, &budget);
    serde_json::to_value(answer.unwrap_or_else(|_| panic!("it was late"))).unwrap()
}

#[test]
fn new_task_settings_answers_what_is_kept_and_what_can_be() {
    let desk = Desk::new();
    let develop =
        json!({ "reference": "refs/heads/develop", "name": "develop", "isRemote": false });
    let main = json!({ "reference": "refs/heads/main", "name": "main", "isRemote": false });
    let own_way = json!({
        "kind": "read",
        "settings": {
            "file": "read",
            "unreadable": [],
            "startingPoint": { "kept": null, "automatic": "main", "branches": [develop, main] },
            "prefix": null,
            "place": { "kept": null, "beside": desk.at("shop-worktrees") },
        },
    });
    assert_eq!(told(&desk, "shop"), own_way);

    desk.keep("shop", &prefix("fix/")).unwrap();
    desk.keep("shop", &starts_at("refs/heads/develop")).unwrap();
    let mut kept = own_way;
    kept["settings"]["prefix"] = json!("fix/");
    kept["settings"]["startingPoint"]["kept"] = json!({ "branch": develop, "isThere": true });
    assert_eq!(told(&desk, "shop"), kept);
    assert_eq!(told(&desk, "other")["settings"]["prefix"], json!(null));

    fs::write(desk.at("records/project-settings.json"), "{").unwrap();
    assert_eq!(told(&desk, "shop")["settings"]["file"], "damaged");
}

#[test]
fn new_task_settings_has_a_test_for_each_failure() {
    let desk = Desk::new();
    fs::create_dir(desk.at("not-granted")).unwrap();
    for (folder, why) in [("not-granted", "not-granted"), ("trees", "no-repository")] {
        let unread = json!({ "kind": "unread", "why": why });
        assert_eq!(told(&desk, folder), unread);
    }
}
