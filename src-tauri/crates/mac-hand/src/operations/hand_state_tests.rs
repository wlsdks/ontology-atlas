use atlas_contract::Moment;
use hand_rules::names::BundleId;
use turn_door::{ConversationKey, Road};
use uuid::Uuid;

use super::*;
use crate::state::{AppName, HandPermission, HandWaits};

const NOTES: &str = "com.apple.notes";
const REMINDERS: &str = "com.apple.reminders";

fn app(id: &str) -> AppId {
    AppId::from(&BundleId::parse(id).expect("an identifier"))
}

fn row(id: &str, permission: HandPermission) -> PickRow {
    PickRow {
        id: app(id),
        name: id.into(),
        permission,
        last: None,
        needs_own_yes: false,
    }
}

fn conversation(number: u128) -> HandConversation {
    let key = ConversationKey {
        road: Road::Chat,
        id: Uuid::from_u128(number),
    };
    HandConversation::from(&key)
}

fn at_work(number: u128, id: &str, waits: HandWaits) -> HandAtWork {
    let at = Moment::at_epoch_ms(0).expect("a moment");
    HandAtWork {
        conversation: conversation(number),
        app: AppName {
            id: app(id),
            name: id.into(),
        },
        began_at: at,
        last_act_at: at,
        waits,
        is_stopped: false,
        is_turn_open: true,
        steps: Vec::new(),
    }
}

fn after(items: Vec<HandStateItem>) -> HandStateSnapshot {
    let mut present = HandStateSnapshot {
        is_offered: true,
        switch: HandSwitch {
            is_on: true,
            is_kept: Some(true),
            stopped: None,
        },
        control: HandControl {
            is_shown: true,
            has_keys: false,
        },
        is_list_added_to: true,
        trouble: None,
        permission: HandPermission::Unknown,
        every_app: HandEveryApp {
            is_allowed: false,
            is_kept: Some(true),
        },
        picks: Vec::new(),
        asks: Vec::new(),
        at_work: Vec::new(),
        records: Vec::new(),
    };
    for item in items {
        HandState::fold(&mut present, item);
    }
    present
}

#[test]
fn a_row_told_again_takes_its_own_place_and_no_other() {
    let picked = |id, permission| HandStateItem::Picked {
        row: row(id, permission),
    };
    let present = after(vec![
        picked(NOTES, HandPermission::Unknown),
        picked(REMINDERS, HandPermission::Unknown),
        picked(NOTES, HandPermission::Allowed),
    ]);
    assert_eq!(
        present.picks,
        [
            row(NOTES, HandPermission::Allowed),
            row(REMINDERS, HandPermission::Unknown)
        ]
    );
}

#[test]
fn work_that_ended_leaves_what_the_same_talk_and_the_same_app_still_do() {
    let works = |number, id| HandStateItem::Works {
        at_work: at_work(number, id, HandWaits::Nothing),
    };
    let present = after(vec![
        works(1, NOTES),
        works(1, REMINDERS),
        works(2, NOTES),
        HandStateItem::Left {
            conversation: conversation(1),
            app: app(NOTES),
        },
    ]);
    assert_eq!(
        present.at_work,
        [
            at_work(1, REMINDERS, HandWaits::Nothing),
            at_work(2, NOTES, HandWaits::Nothing)
        ]
    );
}
