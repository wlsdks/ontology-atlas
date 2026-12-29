use std::fs;

use atlas_contract::FailureCode;
use started_work::{RulesNotKept, UsualRules};

use super::{RuleVersionDeleteFailure, RuleVersionDeleteTarget, look};
use crate::compositions::new_tasks::operations::new_task_setting_keep::tests::Desk;

fn code(why: RulesNotKept) -> &'static str {
    RuleVersionDeleteFailure::from(why).code()
}

fn target(desk: &Desk, number: u32) -> RuleVersionDeleteTarget {
    RuleVersionDeleteTarget {
        folder: desk.at("shop"),
        number,
    }
}

#[test]
fn rule_version_delete_keeps_one_that_a_model_took_since_the_offer() {
    let desk = Desk::new();
    desk.save_rules("one");
    let one = target(&desk, 1);
    assert!(look(&desk.work, &one).is_ok());
    let usual = UsualRules::Version { number: 1 };
    desk.work.use_rules(&one.folder, "opus", usual).unwrap();
    let refused = look(&desk.work, &one).map_err(|why| why.code());
    assert_eq!(refused, Err("rule-version-delete-in-use"));
    let deleted = desk.work.delete_rules(&one.folder, 1);
    assert_eq!(deleted, Err(RulesNotKept::InUse));
}

#[test]
fn rule_version_delete_has_a_test_for_each_failure() {
    let desk = Desk::new();
    desk.save_rules("one");
    let refused =
        |target: RuleVersionDeleteTarget| look(&desk.work, &target).map_err(|why| why.code());
    let of_nobody = RuleVersionDeleteTarget {
        folder: desk.at("not-granted"),
        number: 1,
    };
    assert_eq!(refused(of_nobody), Err("rule-version-delete-no-project"));
    let unsaved = target(&desk, 9);
    assert_eq!(refused(unsaved), Err("rule-version-delete-no-such-version"));
    fs::write(desk.list_of_rules(), "{").unwrap();
    let unread = target(&desk, 1);
    assert_eq!(refused(unread), Err("rule-version-delete-file-unread"));
    assert_eq!(
        code(RulesNotKept::NotSaved),
        "rule-version-delete-not-saved"
    );
}
