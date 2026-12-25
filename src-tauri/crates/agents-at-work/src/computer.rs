use std::sync::Arc;

use machine_calls::processes::{KernelProcesses, Processes};
use machine_calls::resources::Resources;

/// Where an act reads what runs, right before it changes something.
pub trait Computer: Processes + Resources + Send + Sync {}
impl<C: Processes + Resources + Send + Sync> Computer for C {}

pub fn this_computer() -> Arc<dyn Computer> {
    Arc::new(KernelProcesses)
}
