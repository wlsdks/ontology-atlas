//! `layout`: one wire request in, its reply out, through the entry point the app's command calls.

use std::io::Read;

use map_layout::wire::{answer as answer_request, seeded_answer};

/// Cores the app's layout pool leaves to everything else, and its largest size; the program uses
/// the same count so a reply costs what the app's would. Positions do not depend on it.
const CORES_LEFT_BESIDE_A_LAYOUT: usize = 2;
const LAYOUT_THREADS_MAX: usize = 6;

pub(crate) enum Placement {
    Settled,
    Seeded,
}

fn never_stopped() -> bool {
    false
}

fn layout_threads() -> usize {
    std::thread::available_parallelism()
        .map_or(1, std::num::NonZeroUsize::get)
        .saturating_sub(CORES_LEFT_BESIDE_A_LAYOUT)
        .clamp(1, LAYOUT_THREADS_MAX)
}

/// The reply to the request on `input`. O(request bytes) to read, then the layout's own cost.
pub(crate) fn answer(input: &mut dyn Read, placement: Placement) -> Result<Vec<u8>, String> {
    let mut request = Vec::new();
    input
        .read_to_end(&mut request)
        .map_err(|error| format!("could not read the request: {error}"))?;
    let reply = match placement {
        Placement::Settled => answer_request(&request, layout_threads(), &never_stopped),
        Placement::Seeded => seeded_answer(&request),
    };
    reply.map_err(|error| format!("the layout request was refused: {error}"))
}
