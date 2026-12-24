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
        claims: Vec::new(),
        made_at,
        run: Box::new(|_, _| Arc::new([])),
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
        desk.begin(ACT, young, just_before),
        Ok(Found::Begins(..))
    ));
    let late = desk.begin(ACT, old, now + KEPT_FOR);
    assert_eq!(late.err(), Some(DoorCode::OfferExpired));
    let forgotten = desk.forget_the_old(now + KEPT_FOR);
    assert_eq!(forgotten.len(), 1, "handed back, not dropped here");
}

#[test]
fn a_press_is_kept_while_it_runs_and_its_answer_for_ten_minutes_after() {
    let (mut desk, now) = (Desk::default(), Instant::now());
    let id = offered(&mut desk, now);
    desk.begin(ACT, id, now).expect("the first press begins");
    let ended = now + 3 * KEPT_FOR;
    let while_it_runs = desk.begin(ACT, id, ended);
    assert!(matches!(while_it_runs, Ok(Found::Begun(_))));
    desk.end(id, Err(DoorCode::AtlasDefect), ended);
    let soon_after = desk.begin(ACT, id, ended + KEPT_FOR / 2);
    assert!(matches!(soon_after, Ok(Found::Begun(_))));
    let forgotten = desk.begin(ACT, id, ended + KEPT_FOR);
    assert_eq!(forgotten.err(), Some(DoorCode::OfferExpired));
}
