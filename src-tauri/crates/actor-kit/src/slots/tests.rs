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

fn runtime() -> Runtime {
    Builder::new_multi_thread().enable_time().build().unwrap()
}

#[test]
fn work_that_hangs_holds_its_slots_and_a_later_asker_is_told_on_time() {
    let runtime = runtime();
    let (slots, gate) = (Slots::new(2), Gate::default());
    let asks: Vec<_> = (0..600)
        .map(|_| {
            let (slots, gate) = (slots.clone(), gate.clone());
            runtime.spawn(async move { slots.run(SHORT, move || gate.pass()).await })
        })
        .collect();
    let told: Vec<_> = asks
        .into_iter()
        .map(|ask| runtime.block_on(ask).unwrap())
        .collect();
    let inside = gate.0.inside.load(SeqCst);
    let abandoned_work_ran = Arc::new(AtomicBool::new(false));
    let ran = Arc::clone(&abandoned_work_ran);
    let queued = runtime.block_on(slots.run(SHORT, move || ran.store(true, SeqCst)));
    let elsewhere = runtime.block_on(Slots::new(2).run(LONG, || 1));
    gate.open();

    let too_late = Err(Stopped::DeadlinePassed);
    assert!(told.iter().all(|answer| *answer == too_late));
    assert_eq!(inside, 2, "a passed deadline does not free a slot");
    assert_eq!(queued, too_late);
    assert_eq!(elsewhere, Ok(1), "other work has slots of its own");
    assert_eq!(runtime.block_on(slots.run(LONG, || 2)), Ok(2));
    assert!(!abandoned_work_ran.load(SeqCst));
}

#[test]
fn work_that_panics_says_so_and_gives_its_slot_back() {
    let (runtime, slots) = (runtime(), Slots::new(1));
    let fell = runtime.block_on(slots.run(LONG, || panic!("planted")));
    assert_eq!(fell, Err::<(), _>(Stopped::Panicked));
    assert_eq!(runtime.block_on(slots.run(LONG, || 1)), Ok(1));
}
