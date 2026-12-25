use std::sync::Arc;

use machine_calls::processes::{KernelProcesses, Processes, Unlisted};
use machine_calls::resources::Resources;
use machine_facts::{Listing, listed_processes};

/// Where an act reads what runs, right before it changes something.
pub trait Computer: Processes + Resources + Send + Sync {}
impl<C: Processes + Resources + Send + Sync> Computer for C {}

pub fn this_computer() -> Arc<dyn Computer> {
    Arc::new(KernelProcesses)
}

/// The processes that run now, not those of a table made for whoever shows them.
pub fn running_now(computer: &dyn Computer) -> Result<Listing, Unlisted> {
    listed_processes(computer)
}
