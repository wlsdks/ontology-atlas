use std::fs;

use atlas_contract::FailureCode;
use started_work::{RulesNotKept, UsualRules};

use super::{RuleVersionUseFailure, RuleVersionUseTarget, look};
use crate::compositions::new_tasks::operations::new_task_setting_keep::tests::Desk;

fn code(why: RulesNotKept) -> &'static str {
    RuleVersionUseFailure::from(why).code()
}

fn target(desk: &Desk, model: &str, number: u32) -> RuleVersionUseTarget {
    RuleVersionUseTarget {
        folder: desk.at("shop"),
        model: model.to_owned(),
        usual: UsualRules::Version { number },
    }
}

#[test]
fn rule_version_use_sees_what_the_model_reads_now() {
    let desk = Desk::new();
    desk.save_rules("one");
    desk.save_rules("two");
    let back = target(&desk, "opus", 1);
    assert_eq!(look(&desk.work, &back), Ok(None));
    let usual = UsualRules::Version { number: 2 };
    desk.work.use_rules(&back.folder, "opus", usual).unwrap();
    assert_eq!(look(&desk.work, &back), Ok(Some(2)));
}

#[test]
fn rule_version_use_has_a_test_for_each_failure() {
    let desk = Desk::new();
    desk.save_rules("one");
    let refused =
        |target: RuleVersionUseTarget| look(&desk.work, &target).map_err(|why| why.code());
    let of_nobody = RuleVersionUseTarget {
        folder: desk.at("not-granted"),
        ..target(&desk, "opus", 1)
    };
    assert_eq!(refused(of_nobody), Err("rule-version-use-no-project"));
    let unsaved = target(&desk, "opus", 9);
    assert_eq!(refused(unsaved), Err("rule-version-use-no-such-version"));
    let unnamed = target(&desk, "$(id)", 1);
    assert_eq!(refused(unnamed), Err("rule-version-use-no-such-model"));
    fs::write(desk.list_of_rules(), "{").unwrap();
    let unread = target(&desk, "opus", 1);
    assert_eq!(refused(unread), Err("rule-version-use-file-unread"));
    assert_eq!(code(RulesNotKept::NotSaved), "rule-version-use-not-saved");
}
