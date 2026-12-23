use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst};
use std::sync::{Condvar, Mutex};

use tokio::runtime::{Builder, Runtime};

use super::*;

const LONG: Duration = Duration::from_mins(1);
const SHORT: Duration = Duration::from_millis(50);

/// Work that waits until the test opens the gate, as a read of a dead mount does.
#[derive(Clone, Default)]
struct Gate(Arc<GateState>);

#[derive(Default)]
struct GateState {
    inside: AtomicUsize,
    open: Mutex<bool>,
    opened: Condvar,
}

impl Gate {
    fn pass(&self) {
        self.0.inside.fetch_add(1, SeqCst);
        let closed = self.0.open.lock().unwrap();
        drop(self.0.opened.wait_while(closed, |open| !*open).unwrap());
        self.0.inside.fetch_sub(1, SeqCst);
    }

    fn open(&self) {
        *self.0.open.lock().unwrap() = true;
        self.0.opened.notify_all();
    }
}

fn two_each(altogether: usize) -> Slots<String> {
    Slots::new(AtOnce {
        each_subject: 2,
        altogether,
    })
}

fn runtime() -> Runtime {
    Builder::new_multi_thread().enable_time().build().unwrap()
}

#[test]
fn work_that_hangs_holds_its_slots_and_a_later_asker_is_told_on_time() {
    let runtime = runtime();
    let (slots, gate) = (two_each(8), Gate::default());
    let asks: Vec<_> = (0..600)
        .map(|_| {
            let (slots, gate) = (slots.clone(), gate.clone());
            runtime.spawn(async move { slots.run(None, SHORT, move || gate.pass()).await })
        })
        .collect();
    let told: Vec<_> = asks
        .into_iter()
        .map(|ask| runtime.block_on(ask).unwrap())
        .collect();
    let inside = gate.0.inside.load(SeqCst);
    let abandoned_work_ran = Arc::new(AtomicBool::new(false));
    let ran = Arc::clone(&abandoned_work_ran);
    let queued = runtime.block_on(slots.run(None, SHORT, move || ran.store(true, SeqCst)));
    let elsewhere = runtime.block_on(two_each(8).run(None, LONG, || 1));
    gate.open();

    let too_late = Err(Stopped::DeadlinePassed);
    assert!(told.iter().all(|answer| *answer == too_late));
    assert_eq!(inside, 2, "a passed deadline does not free a slot");
    assert_eq!(queued, too_late);
    assert_eq!(elsewhere, Ok(1), "other work has slots of its own");
    assert_eq!(runtime.block_on(slots.run(None, LONG, || 2)), Ok(2));
    assert!(!abandoned_work_ran.load(SeqCst));
}

#[test]
fn work_that_panics_says_so_and_gives_its_slot_back() {
    let (runtime, slots) = (runtime(), two_each(1));
    let fell = runtime.block_on(slots.run(None, LONG, || panic!("planted")));
    assert_eq!(fell, Err::<(), _>(Stopped::Panicked));
    assert_eq!(runtime.block_on(slots.run(None, LONG, || 1)), Ok(1));
}

#[test]
fn a_subject_that_hangs_keeps_no_turn_from_another_until_all_threads_are_held() {
    let runtime = runtime();
    let (slots, gate) = (two_each(4), Gate::default());
    let hang_on = |subject: &str| {
        for _ in 0..3 {
            let gate = gate.clone();
            let hung = slots.run(Some(subject.to_string()), SHORT, move || gate.pass());
            assert_eq!(runtime.block_on(hung), Err(Stopped::DeadlinePassed));
        }
    };
    let about =
        |subject: &str, limit| runtime.block_on(slots.run(Some(subject.to_string()), limit, || 5));

    hang_on("dead");
    let beside_one = about("alive", LONG);
    hang_on("dead too");
    let beside_two = about("alive", SHORT);
    let inside = gate.0.inside.load(SeqCst);
    gate.open();

    assert_eq!(beside_one, Ok(5), "one dead subject starved another");
    assert_eq!(beside_two, Err(Stopped::DeadlinePassed));
    assert_eq!(inside, 4, "two threads for each, and no more than four");
    assert_eq!(about("alive", LONG), Ok(5));
}

/// Eight waiting asks about one dead repository hold two threads, and none of the others' turns.
#[test]
fn asks_that_wait_for_a_dead_subject_hold_no_turn_of_another() {
    let runtime = runtime();
    let (slots, gate) = (two_each(8), Gate::default());
    let asks: Vec<_> = (0..8)
        .map(|_| {
            let (slots, gate) = (slots.clone(), gate.clone());
            let work = move || gate.pass();
            runtime.spawn(async move { slots.run(Some("dead".into()), LONG, work).await })
        })
        .collect();
    while gate.0.inside.load(SeqCst) < 2 {
        std::thread::yield_now();
    }
    std::thread::sleep(SHORT);
    let alive = runtime.block_on(slots.run(Some("alive".into()), LONG / 30, || 5));
    gate.open();
    assert_eq!(alive, Ok(5));
    for ask in asks {
        assert_eq!(runtime.block_on(ask).unwrap(), Ok(()));
    }
}

#[test]
fn a_subject_nothing_waits_for_is_forgotten() {
    let (runtime, slots) = (runtime(), two_each(8));
    for subject in 0..100 {
        let ran = runtime.block_on(slots.run(Some(subject.to_string()), LONG, || ()));
        assert_eq!(ran, Ok(()));
    }
    let held = slots.0.of_subject.lock().unwrap().len();
    assert!(held <= 1, "{held} subjects are held and nothing runs");
}
