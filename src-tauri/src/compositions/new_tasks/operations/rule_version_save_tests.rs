use std::fs;

use atlas_contract::FailureCode;
use started_work::{RulesNotKept};

use super::{RuleVersionSaveFailure, RuleVersionSaveTarget, look};
use crate::compositions::new_tasks::operations::new_task_setting_keep::tests::Desk;

fn code(why: RulesNotKept) -> &'static str {
    RuleVersionSaveFailure::from(why).code()
}

#[test]
fn rule_version_save_changes_nothing_where_another_press_took_the_number() {
    let desk = Desk::new();
    desk.write_rules("one");
    let target = RuleVersionSaveTarget {
        folder: desk.at("shop"),
    };
    assert_eq!(look(&desk.work, &target), Ok(1));
    desk.save_rules("another");
    desk.write_rules("one");
    assert_eq!(look(&desk.work, &target), Ok(2));
    assert_eq!(desk.save_rules("one"), 2);
    assert_eq!(look(&desk.work, &target), Ok(2));
}

#[test]
fn rule_version_save_has_a_test_for_each_failure() {
    let desk = Desk::new();
    let refused = |name: &str| {
        let folder = desk.at(name);
        look(&desk.work, &RuleVersionSaveTarget { folder }).map_err(|why| why.code())
    };
    assert_eq!(refused("not-granted"), Err("rule-version-save-no-project"));
    assert_eq!(refused("shop"), Err("rule-version-save-nothing-to-save"));
    fs::write(desk.at("outside.md"), "outside").unwrap();
    desk.write_rules("@../outside.md");
    assert_eq!(refused("shop"), Err("rule-version-save-not-readable"));
    desk.save_rules("one");
    fs::write(desk.list_of_rules(), "{").unwrap();
    assert_eq!(refused("shop"), Err("rule-version-save-file-unread"));
    assert_eq!(fs::read_to_string(desk.list_of_rules()).unwrap(), "{");
    assert_eq!(code(RulesNotKept::NotSaved), "rule-version-save-not-saved");
}
