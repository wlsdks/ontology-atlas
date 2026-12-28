//! Load read whole on this Mac, for the processes a test started and nothing else.

use std::time::Duration;

use machine_calls::one_tree::OneTree;
use machine_facts::{Known, LoadReader, MachineFacts};
use tauri::async_runtime::{block_on, handle};

use super::{Asked, LoadRead, joined};
use agents_at_work::script_name::script_name;

/// A first reading, so it has no rates; `None` when this Mac was not read.
pub(crate) fn read_of(tree: OneTree, asked: Asked<'_>) -> Option<LoadRead> {
    let facts = MachineFacts::of(handle().inner(), tree, script_name);
    block_on(facts.switch_load(LoadReader::Work, true));
    let Some(Known::Yes(load)) = block_on(facts.load(LoadReader::Work, Duration::from_secs(5)))
    else {
        return None;
    };
    Some(joined(&load, asked))
}
