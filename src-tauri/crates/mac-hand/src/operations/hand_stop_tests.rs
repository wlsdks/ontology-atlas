use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use act_door::{CatalogueBuilder, Door, PageMint, Turns};
use atlas_contract::Moment;
use confined_files::fault_points::{Fault, FaultRun};
use hand_rules::names::BundleId;
use serde_json::{Value, json};
use test_acts::{Acts, Told};
use tokio::runtime::Builder;
use turn_door::{ConversationKey, Road};
use uuid::Uuid;

use crate::Desk;
use crate::at_work::only;
use crate::state::{
    ActKind, AppId, AppName, HandAtWork, HandConversation, HandStep, HandWaits, StepBecame,
};

static MINT: LazyLock<PageMint> = LazyLock::new(|| PageMint::take().expect("the one mint"));

/// A conversation whose press of "보내기" went out and has no answer yet.
fn pressing() -> HandAtWork {
    let at = Moment::at_epoch_ms(0).expect("a moment");
    let key = ConversationKey {
        road: Road::Chat,
        id: Uuid::nil(),
    };
    HandAtWork {
        conversation: HandConversation::from(&key),
        app: AppName {
            id: AppId::from(&BundleId::parse("com.apple.mail").expect("an identifier")),
            name: "Mail".into(),
        },
        began_at: at,
        last_act_at: at,
        waits: HandWaits::Nothing,
        is_turn_open: true,
        steps: vec![HandStep {
            n: 1,
            act: ActKind::Press,
            part: "보내기".into(),
            text: None,
            became: StepBecame::Sent,
            what: None,
        }],
    }
}

fn acts_with_log_in(data: &Path) -> Acts {
    let door = Door::with_log_in(data.to_path_buf(), Turns::shared_with_nobody());
    let mut catalogue = CatalogueBuilder::with_door(door);
    crate::operations::register(&mut catalogue, &Desk::with(only(pressing())));
    Acts::of(catalogue, Builder::new_multi_thread(), || MINT.caller())
}

fn pressed(acts: &Acts, name: &str, input: &Value) -> Told {
    acts.pressed(&acts.offer(name, input)?)
}

fn stop() -> Value {
    json!({ "conversation": Uuid::nil() })
}

#[test]
fn a_stop_tells_what_was_on_its_way_and_the_log_names_the_app_alone() {
    let data = tempfile::tempdir().expect("a folder");
    let acts = acts_with_log_in(data.path());
    let stopped = pressed(&acts, "hand_stop", &stop()).expect("it stops");
    assert_eq!(
        stopped,
        json!([{ "kind": "done", "did": { "sent": "보내기" } }])
    );
    let log = fs::read_to_string(data.path().join("acts.log")).expect("a log");
    assert!(log.contains("hand_stop") && log.contains("com.apple.mail"));
    assert!(!log.contains("보내기"), "{log}");
}

/// The disk is full from the first operation of the act log on.
#[test]
fn a_full_disk_holds_no_stop_back_and_lets_nothing_go_on() {
    let data = tempfile::tempdir().expect("a folder");
    let acts = acts_with_log_in(data.path());
    let _full = FaultRun::under(data.path(), 0, Fault::DiskFull);
    let goes_on = json!({ "conversation": Uuid::nil(), "whileInFront": true });
    let held = pressed(&acts, "hand_go_on", &goes_on);
    assert!(format!("{held:?}").contains("cannot-record"), "{held:?}");
    let stopped = pressed(&acts, "hand_stop", &stop()).expect("it stops");
    assert_eq!(
        stopped,
        json!([{ "kind": "done", "did": { "sent": "보내기" }, "isUnrecorded": true }])
    );
}
