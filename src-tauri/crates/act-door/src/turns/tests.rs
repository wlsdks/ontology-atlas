use std::path::Path;
use std::sync::mpsc;

use super::*;

fn repository(folder: &Path) -> Arc<[Claim]> {
    [Claim::repository(folder)].into()
}

fn until_waiting(turns: &Turns, wanted: usize) {
    while turns.waiting() < wanted {
        thread::yield_now();
    }
}

#[test]
fn turns_are_given_in_the_order_they_were_asked_for() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::default();
    let first = turns.wait(repository(folder.path())).unwrap();
    let (tell, told) = mpsc::channel();
    thread::scope(|scope| {
        for n in 0..8 {
            let (line, tell, claims) = (turns.clone(), tell.clone(), repository(folder.path()));
            scope.spawn(move || {
                let _turn = line.wait(claims).unwrap();
                tell.send(n).unwrap();
            });
            until_waiting(&turns, n + 1);
        }
        drop(first);
    });
    drop(tell);
    assert_eq!(told.iter().collect::<Vec<_>>(), (0..8).collect::<Vec<_>>());
}

#[test]
fn a_change_that_would_wait_for_itself_is_a_defect_at_once() {
    let folder = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let turns = Turns::default();
    let _mine = turns.wait(repository(folder.path())).unwrap();
    for claims in [folder.path(), other.path()].map(repository) {
        assert_eq!(turns.wait(claims).err(), Some(DoorCode::AtlasDefect));
    }
}

#[test]
fn a_wait_ends_at_its_time_and_leaves_the_line() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::default();
    let _held = turns.wait(repository(folder.path())).unwrap();
    let late = thread::scope(|scope| {
        let soon = Instant::now() + Duration::from_millis(20);
        let claims = repository(folder.path());
        let line = &turns;
        let waits = scope.spawn(move || line.wait_until(claims, soon).err());
        waits.join().unwrap()
    });
    assert_eq!((late, turns.waiting()), (Some(DoorCode::Busy), 0));
}

#[test]
fn a_panic_gives_the_turn_on() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::default();
    let fell = thread::scope(|scope| {
        let falls = scope.spawn(|| {
            let _turn = turns.wait(repository(folder.path())).unwrap();
            panic!("planted");
        });
        falls.join().is_err()
    });
    assert!(fell);
    assert!(turns.wait(repository(folder.path())).is_ok());
}

#[test]
fn a_quit_waits_for_a_command_that_changes_and_refuses_the_next() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::default();
    let held = turns.wait(repository(folder.path())).unwrap();
    turns.close();
    assert_eq!(turns.drain(Instant::now()), Drained::SomeStillRun);
    drop(held);
    assert_eq!(turns.drain(Instant::now()), Drained::All);
    let next = turns.wait(repository(folder.path()));
    assert_eq!(next.err(), Some(DoorCode::AppClosing));
}

#[test]
fn a_turn_asked_for_now_passes_nobody_and_never_waits() {
    let [shop, yard, street] = [(); 3].map(|()| tempfile::tempdir().unwrap());
    let turns = Turns::default();
    let held = turns.now(repository(shop.path())).unwrap();
    thread::scope(|scope| {
        let both = [shop.path(), yard.path()].map(Claim::repository);
        let waits = scope.spawn(|| turns.wait(both).map(drop));
        until_waiting(&turns, 1);
        let asked = |folder: &Path| turns.now(repository(folder)).map(drop);
        let elsewhere = scope.spawn(move || [shop.path(), yard.path(), street.path()].map(asked));
        let busy = Err(DoorCode::Busy);
        assert_eq!(elsewhere.join().unwrap(), [busy, busy, Ok(())]);
        assert_eq!(turns.waiting(), 1, "and leaves nothing in the line");
        drop(held);
        assert_eq!(waits.join().unwrap(), Ok(()));
    });
}

#[test]
fn a_quit_wakes_whoever_waits() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::default();
    let _held = turns.wait(repository(folder.path())).unwrap();
    let (tell, told) = mpsc::channel();
    let (line, claims) = (turns.clone(), repository(folder.path()));
    thread::spawn(move || tell.send(line.wait(claims).map(drop)));
    until_waiting(&turns, 1);
    turns.close();
    let answer = told.recv_timeout(LONGEST_WAIT / 3);
    assert_eq!(answer, Ok(Err(DoorCode::AppClosing)));
}
