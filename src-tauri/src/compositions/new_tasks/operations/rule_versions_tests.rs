use std::fs;
use std::time::Duration;

use act_door::{CatalogueBuilder, Door};
use atlas_contract::{Budget, Fetches};
use serde_json::{Value, json};
use started_work::{FolderRules, RulesListUnread, UsualRules};

use super::{RuleVersions, RuleVersionsInput, RuleVersionsOutput};
use crate::act_crash_tests::Scene;
use crate::compositions::new_tasks::operations::new_task_setting_keep::tests::Desk;
use crate::compositions::new_tasks::operations::rule_version_delete::RuleVersionDelete;
use crate::compositions::new_tasks::operations::rule_version_save::RuleVersionSave;
use crate::compositions::new_tasks::operations::rule_version_use::RuleVersionUse;

const LIST: &str = "records/rule-versions/versions.json";

impl Desk {
    /// The rules of the project `shop`.
    pub(crate) fn write_rules(&self, text: &str) {
        fs::write(self.at("shop/CLAUDE.md"), text).unwrap();
    }

    pub(crate) fn save_rules(&self, text: &str) -> u32 {
        self.write_rules(text);
        self.work.save_rules(&self.at("shop")).unwrap()
    }

    pub(crate) fn list_of_rules(&self) -> std::path::PathBuf {
        self.at(LIST)
    }

    fn asked_of_shop(&self, more: &Value) -> Value {
        let mut input = json!({ "repositoryPath": self.at("shop") });
        for (name, value) in more.as_object().unwrap() {
            input[name] = value.clone();
        }
        input
    }
}

fn scene(desk: Desk, catalogue: CatalogueBuilder, more: &Value) -> Scene {
    Scene {
        catalogue,
        input: desk.asked_of_shop(more),
        flips: desk.list_of_rules(),
        keeps: Box::new(desk),
    }
}

pub(crate) fn save_scene(door: Door) -> Scene {
    let desk = Desk::new();
    desk.write_rules("one");
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<RuleVersionSave>(desk.work.clone());
    scene(desk, catalogue, &json!({}))
}

pub(crate) fn use_scene(door: Door) -> Scene {
    let desk = Desk::new();
    desk.save_rules("one");
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<RuleVersionUse>(desk.work.clone());
    let usual = json!({ "kind": "version", "number": 1 });
    scene(desk, catalogue, &json!({ "model": "opus", "usual": usual }))
}

pub(crate) fn delete_scene(door: Door) -> Scene {
    let desk = Desk::new();
    desk.save_rules("one");
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<RuleVersionDelete>(desk.work.clone());
    scene(desk, catalogue, &json!({ "number": 1 }))
}

fn read(desk: &Desk, name: &str) -> RuleVersionsOutput {
    let input = json!({ "repositoryPath": desk.at(name) });
    let input: RuleVersionsInput = serde_json::from_value(input).unwrap();
    let budget = Budget::of(Duration::from_secs(10));
    let told = Fetches::<RuleVersions>::fetch(&desk.work, input, &budget);
    told.unwrap_or_else(|_| panic!("it answers"))
}

#[test]
fn rule_versions_tells_what_is_saved_and_reads_nothing_of_a_folder_nobody_opened() {
    let desk = Desk::new();
    desk.save_rules("one");
    desk.write_rules("two");
    let shop = desk.at("shop");
    let usual = UsualRules::Version { number: 1 };
    desk.work.use_rules(&shop, "opus", usual).unwrap();
    let RuleVersionsOutput::Read { rules } = read(&desk, "shop") else {
        panic!("it is read")
    };
    assert_eq!((rules.next, &rules.folder), (2, &FolderRules::New {}));
    assert_eq!(rules.versions[0].usual_of, ["opus"]);
    assert!(rules.versions[0].can_be_read);
    let RuleVersionsOutput::Read { rules } = read(&desk, "other") else {
        panic!("it is read")
    };
    assert_eq!((rules.next, &rules.folder), (1, &FolderRules::Nothing {}));
    let unread = read(&desk, "not-granted");
    assert!(matches!(unread, RuleVersionsOutput::NoProject {}));
    for (list, says) in [
        ("{", RulesListUnread::Damaged),
        (r#"{"format":2}"#, RulesListUnread::WrittenByNewerAtlas),
    ] {
        fs::write(desk.list_of_rules(), list).unwrap();
        let RuleVersionsOutput::Unread { why } = read(&desk, "shop") else {
            panic!("it is not read")
        };
        assert_eq!(why, says);
    }
}
