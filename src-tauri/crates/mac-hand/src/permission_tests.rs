use serde_json::json;
use tokio::runtime::Builder;

use super::*;
use crate::planted::{
    Does, NOTES, PlantedDesk, PlantedHand, PlantedItem, as_asked, installed, picked,
};
use hand_rules::wire::Permission;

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

#[test]
fn a_permission_the_desk_saw_in_the_last_moment_lets_the_call_through() {
    let hand = PlantedHand::that(|what| match what {
        AskOf::Permission { .. } => Does::Tells(ToldOf::Permission {
            is: Permission::Off,
        }),
        _ => as_asked(what),
    });
    let notes = installed(NOTES, "Notes");
    let item = PlantedItem::with([picked(&notes)]);
    let desk = PlantedDesk::tried(std::slice::from_ref(&notes), item, hand, Duration::ZERO);
    let turn = desk.turn(1);
    let told = std::thread::scope(|scope| {
        let call = scope.spawn(|| desk.looks(&turn, "Notes"));
        let id = &notes.copy.id;
        let until = Instant::now() + Duration::from_secs(20);
        while desk.desk.board().permission(id) != HandPermission::Off {
            assert!(Instant::now() < until, "it never asked");
            std::thread::yield_now();
        }
        // The guide's own look; the call wakes a second after it asked.
        let life = desk.desk.hand().living();
        let mut board = desk.desk.board();
        board.set_permission(id, HandPermission::Allowed, life);
        drop(board);
        call.join().expect("it answers")
    });
    assert!(told.contains("Send"), "{told}");
}
