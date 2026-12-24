//! What the test acts read and change, and where a test can stop, slow or break them.

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::sync::{Arc, Condvar, Mutex};

use act_door::{Door, Turn};

#[derive(Clone)]
pub struct World(Arc<Inside>);

struct Inside {
    data: PathBuf,
    /// The one fact an offer rests on.
    number: AtomicUsize,
    door: Door,
    gate: Gate,
}

/// Where a change waits until the test lets it go on.
#[derive(Default)]
struct Gate {
    state: Mutex<GateState>,
    changed: Condvar,
}

#[derive(Default)]
struct GateState {
    arrived: usize,
    let_through: usize,
}

impl World {
    pub fn new(data: PathBuf, door: Door) -> Self {
        Self(Arc::new(Inside {
            data,
            number: AtomicUsize::new(0),
            door,
            gate: Gate::default(),
        }))
    }

    pub fn number(&self) -> usize {
        self.0.number.load(SeqCst)
    }

    pub fn change_the_number(&self) {
        self.0.number.fetch_add(1, SeqCst);
    }

    pub fn quit(&self) {
        self.0.door.close();
    }

    pub fn place(&self, name: &str) -> PathBuf {
        self.0.data.join(name)
    }

    /// The effect: one byte more in a file, so two effects never look like one.
    pub fn add(&self, _: &Turn) {
        let mut file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.place("effects"))
            .unwrap();
        file.write_all(b"x").unwrap();
    }

    pub fn effects(&self) -> usize {
        fs::read(self.place("effects")).map_or(0, |bytes| bytes.len())
    }

    pub fn wait_at_the_gate(&self) {
        let mut state = self.0.gate.state.lock().unwrap();
        state.arrived += 1;
        let own = state.arrived;
        self.0.gate.changed.notify_all();
        let shut = |state: &mut GateState| state.let_through < own;
        drop(self.0.gate.changed.wait_while(state, shut).unwrap());
    }

    pub fn until_arrived(&self, wanted: usize) {
        let state = self.0.gate.state.lock().unwrap();
        let missing = |state: &mut GateState| state.arrived < wanted;
        drop(self.0.gate.changed.wait_while(state, missing).unwrap());
    }

    pub fn let_through(&self, all_up_to: usize) {
        self.0.gate.state.lock().unwrap().let_through = all_up_to;
        self.0.gate.changed.notify_all();
    }
}
