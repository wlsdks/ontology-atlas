use serde_json::json;
use tokio::runtime::Builder;

use super::*;
use crate::planted::{NOTES, PlantedDesk, PlantedHand, PlantedItem, as_asked, installed};

#[test]
fn an_app_that_was_picked_is_checked_at_once() {
    let threads = Builder::new_multi_thread().enable_time().build();
    let threads = threads.expect("a runtime");
    let (later, notes) = (threads.handle(), installed(NOTES, "Notes"));
    let (item, hand) = (PlantedItem::default(), PlantedHand::that(as_asked));
    let desk = PlantedDesk::tried_beside(later, &[notes], item, hand, Duration::ZERO);
    let picked = desk.does("hand_pick", &json!({ "id": NOTES }));
    assert!(picked.is_ok(), "{picked:?}");
    let until = Instant::now() + Duration::from_secs(20);
    while desk.present()["picks"][0]["permission"] != "allowed" {
        assert!(Instant::now() < until, "it never came");
        std::thread::yield_now();
    }
}
