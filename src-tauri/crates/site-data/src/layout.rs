//! `layout`: one wire request in, its reply out, through the entry point the app's command calls.

use std::io::Read;

use map_layout::wire::{
    answer as answer_request, layout_threads, seeded_answer, LAYOUT_REQUEST_BYTES_MAX,
};

pub(crate) enum Placement {
    Settled,
    Seeded,
}

fn never_stopped() -> bool {
    false
}

/// The reply to the request on `input`, which is refused past [`LAYOUT_REQUEST_BYTES_MAX`] bytes.
/// O(request bytes) to read, then the layout's own cost.
pub(crate) fn answer(input: &mut dyn Read, placement: Placement) -> Result<Vec<u8>, String> {
    let mut request = Vec::new();
    input
        .take(LAYOUT_REQUEST_BYTES_MAX as u64 + 1)
        .read_to_end(&mut request)
        .map_err(|error| format!("could not read the request: {error}"))?;
    if request.len() > LAYOUT_REQUEST_BYTES_MAX {
        return Err(format!(
            "the layout request is larger than {LAYOUT_REQUEST_BYTES_MAX} bytes"
        ));
    }
    let threads =
        layout_threads(std::thread::available_parallelism().map_or(1, std::num::NonZeroUsize::get));
    let reply = match placement {
        Placement::Settled => answer_request(&request, threads, &never_stopped),
        Placement::Seeded => seeded_answer(&request),
    };
    reply.map_err(|error| format!("the layout request was refused: {error}"))
}
