use std::sync::Arc;
use std::time::Instant;

use atlas_contract::DoorCode;

use super::{Desk, Found, KEPT_FOR, Offer};
use crate::Turns;
use crate::door::OfferId;

const ACT: &str = "probe_act";

fn offered(desk: &mut Desk, made_at: Instant) -> OfferId {
    let id = OfferId::new();
    let offer = Offer {
        act: ACT,
        claims: [].into(),
        made_at,
        run: Box::new(|_, _| Arc::new([])),
    };
    desk.put(id, offer);
    id
}

fn begin(desk: &mut Desk, id: OfferId, now: Instant) -> Result<Found, DoorCode> {
    let claims = desk.claims_of(ACT, id, now);
    let turn = claims.map(|claims| Turns::default().wait(claims));
    desk.begin(ACT, id, now, turn.transpose())
}

#[test]
fn an_offer_stands_for_ten_minutes() {
    let (mut desk, now) = (Desk::default(), Instant::now());
    let [old, young] = [(); 2].map(|()| offered(&mut desk, now));
    let just_before = now + KEPT_FOR.mul_f32(0.99);
    assert!(matches!(
        begin(&mut desk, young, just_before),
        Ok(Found::Begins { .. })
    ));
    let late = begin(&mut desk, old, now + KEPT_FOR);
    assert_eq!(late.err(), Some(DoorCode::OfferExpired));
    let forgotten = desk.forget_the_old(now + KEPT_FOR);
    assert_eq!(forgotten.len(), 1, "handed back, not dropped here");
}

#[test]
fn a_press_is_kept_while_it_runs_and_its_answer_for_ten_minutes_after() {
    let (mut desk, now) = (Desk::default(), Instant::now());
    let id = offered(&mut desk, now);
    begin(&mut desk, id, now).expect("the first press begins");
    let ended = now + 3 * KEPT_FOR;
    let while_it_runs = begin(&mut desk, id, ended);
    assert!(matches!(while_it_runs, Ok(Found::Begun(_))));
    desk.end(id, Err(DoorCode::AtlasDefect), ended);
    let soon_after = begin(&mut desk, id, ended + KEPT_FOR / 2);
    assert!(matches!(soon_after, Ok(Found::Begun(_))));
    let forgotten = begin(&mut desk, id, ended + KEPT_FOR);
    assert_eq!(forgotten.err(), Some(DoorCode::OfferExpired));
}

#[test]
fn an_offer_whose_press_got_no_turn_still_stands() {
    let (mut desk, now) = (Desk::default(), Instant::now());
    let id = offered(&mut desk, now);
    for refused in [DoorCode::Busy, DoorCode::AppClosing] {
        assert_eq!(desk.begin(ACT, id, now, Err(refused)).err(), Some(refused));
    }
    assert!(matches!(
        begin(&mut desk, id, now),
        Ok(Found::Begins { .. })
    ));
}

#[test]
fn a_press_that_got_no_turn_as_another_of_its_offer_ran_has_that_ones_answer() {
    let (mut desk, now) = (Desk::default(), Instant::now());
    let id = offered(&mut desk, now);
    begin(&mut desk, id, now).expect("the first press begins");
    for refused in [DoorCode::Busy, DoorCode::AppClosing] {
        let joins = desk.begin(ACT, id, now, Err(refused));
        assert!(matches!(joins, Ok(Found::Begun(_))), "{refused:?}");
    }
}
