use std::sync::Arc;
use std::time::Instant;

use atlas_contract::DoorCode;

use super::{Desk, Found, KEPT_FOR, Offer};
use crate::door::OfferId;

const ACT: &str = "probe_act";

fn offered(desk: &mut Desk, made_at: Instant) -> OfferId {
    let id = OfferId::new();
    let offer = Offer {
        act: ACT,
        claims: [].into(),
        made_at,
        stops_first: None,
        run: Box::new(|_, _, _| Arc::new([])),
    };
    desk.put(id, offer);
    id
}

#[test]
fn an_offer_stands_for_ten_minutes() {
    let (mut desk, now) = (Desk::default(), Instant::now());
    let [old, young] = [(); 2].map(|()| offered(&mut desk, now));
    let just_before = now + KEPT_FOR.mul_f32(0.99);
    assert!(matches!(
        desk.take(ACT, young, just_before),
        Ok(Found::Begins { .. })
    ));
    let late = desk.take(ACT, old, now + KEPT_FOR);
    assert_eq!(late.err(), Some(DoorCode::OfferExpired));
    let forgotten = desk.forget_the_old(now + KEPT_FOR);
    assert_eq!(forgotten.len(), 1, "handed back, not dropped here");
}

#[test]
fn a_press_is_kept_while_it_runs_and_its_answer_for_ten_minutes_after() {
    let (mut desk, now) = (Desk::default(), Instant::now());
    let id = offered(&mut desk, now);
    desk.take(ACT, id, now).expect("the first press begins");
    let ended = now + 3 * KEPT_FOR;
    let while_it_runs = desk.take(ACT, id, ended);
    assert!(matches!(while_it_runs, Ok(Found::Begun(_))));
    desk.end(id, Err(DoorCode::AtlasDefect), ended);
    let soon_after = desk.take(ACT, id, ended + KEPT_FOR / 2);
    assert!(matches!(soon_after, Ok(Found::Begun(_))));
    let forgotten = desk.take(ACT, id, ended + KEPT_FOR);
    assert_eq!(forgotten.err(), Some(DoorCode::OfferExpired));
}

#[test]
fn an_offer_whose_press_got_no_turn_stands_again_and_all_who_pressed_it_hear_why() {
    let (mut desk, now) = (Desk::default(), Instant::now());
    let id = offered(&mut desk, now);
    for refused in [DoorCode::Busy, DoorCode::AppClosing] {
        let Ok(Found::Begins { offer, answer }) = desk.take(ACT, id, now) else {
            panic!("the offer stands")
        };
        let Ok(Found::Begun(joined)) = desk.take(ACT, id, now) else {
            panic!("the second press joins the first")
        };
        desk.put_back(id, offer, refused);
        for heard in [answer, joined] {
            assert!(matches!(heard.get(), Some(Err(code)) if *code == refused));
        }
    }
}

#[test]
fn an_offer_whose_press_waits_is_not_forgotten() {
    let (mut desk, now) = (Desk::default(), Instant::now());
    let id = offered(&mut desk, now);
    let waits = desk.take(ACT, id, now);
    assert!(matches!(waits, Ok(Found::Begins { .. })));
    let long_after = now + 2 * KEPT_FOR;
    assert!(desk.forget_the_old(long_after).is_empty());
    let joins = desk.take(ACT, id, long_after);
    assert!(matches!(joins, Ok(Found::Begun(_))));
}
