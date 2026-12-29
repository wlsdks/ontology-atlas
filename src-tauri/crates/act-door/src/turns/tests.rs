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
    let turns = Turns::shared_with_nobody();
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
fn a_turn_knows_that_somebody_waits_for_what_it_holds() {
    let folder = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let turns = Turns::shared_with_nobody();
    let held = turns.wait(repository(folder.path())).unwrap();
    let beside = turns.clone();
    let elsewhere = repository(other.path());
    thread::spawn(move || drop(beside.wait(elsewhere).unwrap()))
        .join()
        .unwrap();
    assert!(!held.is_awaited());
    let (line, claims) = (turns.clone(), repository(folder.path()));
    let waits = thread::spawn(move || drop(line.wait(claims).unwrap()));
    until_waiting(&turns, 1);
    assert!(held.is_awaited());
    drop(held);
    waits.join().unwrap();
}

#[test]
fn a_change_that_would_wait_for_itself_is_a_defect_at_once() {
    let folder = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let turns = Turns::shared_with_nobody();
    let _mine = turns.wait(repository(folder.path())).unwrap();
    for claims in [folder.path(), other.path()].map(repository) {
        assert_eq!(turns.wait(claims).err(), Some(DoorCode::AtlasDefect));
    }
}

#[test]
fn a_wait_ends_at_its_time_and_leaves_the_line() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::shared_with_nobody();
    let _held = turns.wait(repository(folder.path())).unwrap();
    let late = thread::scope(|scope| {
        let soon = Instant::now() + Duration::from_millis(20);
        let claims = repository(folder.path());
        let line = &turns;
        let waits = scope.spawn(move || {
            line.wait_until(claims, soon, SystemTime::now(), &|| false)
                .err()
        });
        waits.join().unwrap()
    });
    assert_eq!((late, turns.waiting()), (Some(DoorCode::Busy), 0));
}

#[test]
fn a_panic_gives_the_turn_on() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::shared_with_nobody();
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
    let turns = Turns::shared_with_nobody();
    let held = turns.wait(repository(folder.path())).unwrap();
    turns.close();
    assert_eq!(turns.drain(Instant::now()), Drained::SomeStillRun);
    drop(held);
    assert_eq!(turns.drain(Instant::now()), Drained::All);
    let next = turns.wait(repository(folder.path()));
    assert_eq!(next.err(), Some(DoorCode::AppClosing));
}

#[test]
fn a_long_change_keeps_what_it_made_and_lets_others_have_the_rest() {
    let [shop, made] = [(); 2].map(|()| tempfile::tempdir().unwrap());
    let turns = Turns::shared_with_nobody();
    let claims = [Claim::repository(shop.path()), Claim::file(made.path())];
    let turn = turns.wait(claims).unwrap();
    thread::scope(|scope| {
        let waits = scope.spawn(|| turns.wait(repository(shop.path())).map(drop));
        until_waiting(&turns, 1);
        let turn = turn.keeping_only(&Claim::file(made.path()));
        assert_eq!(waits.join().unwrap(), Ok(()));
        let asks = scope.spawn(|| turns.now([Claim::file(made.path())]).err());
        assert_eq!(asks.join().unwrap(), Some(DoorCode::Busy));
        turns.close();
        assert_eq!(turns.drain(Instant::now()), Drained::SomeStillRun);
        drop(turn);
        assert_eq!(turns.drain(Instant::now()), Drained::All);
    });
}

#[test]
fn a_turn_asked_for_now_passes_nobody_and_never_waits() {
    let [shop, yard, street] = [(); 3].map(|()| tempfile::tempdir().unwrap());
    let turns = Turns::shared_with_nobody();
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
    let turns = Turns::shared_with_nobody();
    let _held = turns.wait(repository(folder.path())).unwrap();
    let (tell, told) = mpsc::channel();
    let (line, claims) = (turns.clone(), repository(folder.path()));
    thread::spawn(move || tell.send(line.wait(claims).map(drop)));
    until_waiting(&turns, 1);
    turns.close();
    let answer = told.recv_timeout(LONGEST_WAIT / 3);
    assert_eq!(answer, Ok(Err(DoorCode::AppClosing)));
}

#[test]
fn a_turn_is_lent_to_the_threads_of_a_scope() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::shared_with_nobody();
    let turn = turns.wait(repository(folder.path())).unwrap();
    let writes = |turn: &Turn| turn.number();
    let lent = thread::scope(|scope| scope.spawn(|| writes(&turn)).join());
    assert_eq!(lent.unwrap(), turn.number());
}

/// Only what is not `Send` leaves one meaning to `<T as Stays<_>>`.
#[test]
fn a_turn_never_leaves_its_thread() {
    trait Stays<Way> {
        fn holds() {}
    }
    struct IfItIsSend;
    impl<T> Stays<()> for T {}
    impl<T: Send> Stays<IfItIsSend> for T {}
    <Turn as Stays<_>>::holds();
}

#[test]
fn whoever_claims_nothing_is_a_defect() {
    let turns = Turns::shared_with_nobody();
    assert_eq!(turns.wait([]).err(), Some(DoorCode::AtlasDefect));
    assert_eq!(turns.waiting(), 0);
}

/// One asks for what is held and for the yard, and is refused; the other asks for the yard alone,
/// which nobody ever holds or awaits.
#[test]
fn one_who_was_refused_is_in_nobodys_way() {
    let [shop, yard] = [(); 2].map(|()| tempfile::tempdir().unwrap());
    let turns = Turns::shared_with_nobody();
    let _held = turns.wait(repository(shop.path())).unwrap();
    let times = 0..20_000;
    let both: Arc<[Claim]> = [shop.path(), yard.path()].map(Claim::repository).into();
    let alone = repository(yard.path());
    thread::scope(|scope| {
        let refused = scope.spawn(|| {
            let mut asks = times.clone().map(|_| turns.now(Arc::clone(&both)).err());
            assert!(asks.all(|it| it == Some(DoorCode::Busy)));
        });
        let given = scope.spawn(|| {
            let asks = times.clone().map(|_| turns.now(Arc::clone(&alone)));
            assert_eq!(asks.filter(Result::is_err).count(), 0);
        });
        given.join().unwrap();
        refused.join().unwrap();
    });
}

#[test]
fn a_wait_the_computer_slept_through_ends() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::shared_with_nobody();
    let soon = Instant::now() + LONGEST_WAIT;
    let asked = |ago| {
        let asked_at = SystemTime::now() - ago;
        let turn = turns.wait_until(repository(folder.path()), soon, asked_at, &|| false);
        turn.err()
    };
    assert_eq!(asked(LONGEST_WAIT * 2), Some(DoorCode::Busy));
    assert_eq!(asked(LONGEST_WAIT / 2), None);
}

/// Whoever waits behind the one that was stopped is next, though the first still holds its turn.
#[test]
fn one_who_was_stopped_leaves_the_line_at_once() {
    let [garden, yard] = [(); 2].map(|()| tempfile::tempdir().unwrap());
    let turns = Turns::shared_with_nobody();
    let _held = turns.wait(repository(garden.path())).unwrap();
    let (tell, told) = mpsc::channel();
    let (tell_next, told_next) = mpsc::channel();
    let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let both: Arc<[Claim]> = [garden.path(), yard.path()].map(Claim::repository).into();
    let (line, asked) = (turns.clone(), Arc::clone(&stop));
    thread::spawn(move || {
        let is_stopped = || asked.load(std::sync::atomic::Ordering::Relaxed);
        tell.send(
            line.wait_unless(both, &is_stopped)
                .map(|turn| turn.is_some()),
        )
    });
    until_waiting(&turns, 1);
    let (line, behind) = (turns.clone(), repository(yard.path()));
    thread::spawn(move || tell_next.send(line.wait(behind).map(drop)));
    until_waiting(&turns, 2);
    stop.store(true, std::sync::atomic::Ordering::Relaxed);
    turns.look_again();
    assert_eq!(told.recv_timeout(LONGEST_WAIT / 3), Ok(Ok(false)));
    assert_eq!(told_next.recv_timeout(LONGEST_WAIT / 3), Ok(Ok(())));
}

#[test]
fn whoever_steps_aside_lets_others_change_the_same_and_holds_it_again() {
    let folder = tempfile::tempdir().unwrap();
    let turns = Turns::shared_with_nobody();
    let taken_beside =
        |claims| thread::scope(|scope| scope.spawn(|| turns.now(claims).is_ok()).join().unwrap());
    let mine = turns.wait(repository(folder.path())).unwrap();
    let (went, held) = mine.step_aside(|| {
        let still_runs = turns.drain(Instant::now()) == Drained::SomeStillRun;
        (taken_beside(repository(folder.path())), still_runs)
    });
    assert_eq!((went, held), ((true, true), Ok(())));
    assert!(mine.is_held() && !taken_beside(repository(folder.path())));

    let ((), held) = mine.step_aside(|| turns.close());
    assert_eq!(held, Err(DoorCode::AppClosing));
    assert!(!mine.is_held());
    drop(mine);
    assert_eq!(turns.drain(Instant::now()), Drained::All);
}
