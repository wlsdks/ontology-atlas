use std::io::ErrorKind;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use confined_files::OwnLogRefused;

use super::changes::OnStep;
use super::desk::Offer;
use super::{Door, NoRecord, OfferId};
use crate::{Claim, Turns};

/// A value of an act that asks the door for something as it is dropped, and then falls.
struct AsksAndFalls(Door);

impl Drop for AsksAndFalls {
    fn drop(&mut self) {
        self.0.close();
        assert!(std::thread::panicking(), "planted");
    }
}

fn offer_holding(held: AsksAndFalls, made_at: Instant) -> Offer {
    Offer {
        act: "probe_act",
        claims: [Claim::file(Path::new("yard.md"))].into(),
        made_at,
        stops_first: None,
        run: Box::new(move |_, _, _| {
            let _ = &held;
            Arc::new([])
        }),
    }
}

#[test]
fn an_offer_that_ran_out_may_ask_the_door_and_fall_as_it_is_forgotten() {
    let (door, made_at) = (Door::default(), Instant::now());
    for _ in 0..2 {
        let held = AsksAndFalls(door.clone());
        let offer = offer_holding(held, made_at);
        door.desk().put(OfferId::new(), offer);
    }
    door.forget_the_old(made_at + Duration::from_hours(1));
    assert!(
        door.closing().is_some(),
        "both were dropped and this goes on"
    );
}

#[test]
fn what_an_offer_held_may_ask_the_door_and_fall_once_its_press_has_ended() {
    let data = tempfile::tempdir().unwrap();
    let door = Door::with_log_in(data.path().to_path_buf(), Turns::shared_with_nobody());
    let (id, held) = (OfferId::new(), AsksAndFalls(door.clone()));
    let offer = offer_holding(held, Instant::now());
    door.desk().put(id, offer);
    let answer = door.press("probe_act", id, &(Box::new(|_| {}) as OnStep));
    assert_eq!(answer.unwrap().len(), 0, "the answer it had by then");
    assert!(door.closing().is_some());
}

#[test]
fn only_a_log_without_room_may_have_its_line_later_and_never_one_that_cannot_be_locked() {
    let later = |refused: OwnLogRefused| NoRecord::from(refused).for_want_of_space().is_some();
    let answered = |kind: ErrorKind| OwnLogRefused::Unusable(kind.into());
    assert!(later(answered(ErrorKind::StorageFull)));
    assert!(!later(answered(ErrorKind::QuotaExceeded)));
    assert!(!later(answered(ErrorKind::PermissionDenied)));
    assert!(!later(OwnLogRefused::NoLock(ErrorKind::StorageFull.into())));
    assert!(!later(OwnLogRefused::HeldByAnother));
}
