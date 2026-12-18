//! `layout`: one map request that carries its graph in, its reply out, through the entry point the
//! app's command calls. `serve` answers a request about a folder it holds the same way.

use std::io::Read;

use map_layout::wire::{layout_threads, WireError, LAYOUT_REQUEST_BYTES_MAX};
use map_model::wire::{answer as answer_request, seeded_answer};
use map_model::MapRows;

pub(crate) enum Placement {
    Settled,
    Seeded,
}

fn never_stopped() -> bool {
    false
}

/// The reply to one request, laid out to the end.
pub(crate) fn settled(request: &[u8], held: Option<MapRows>) -> Result<Vec<u8>, WireError> {
    let cores = std::thread::available_parallelism().map_or(1, std::num::NonZeroUsize::get);
    answer_request(request, held, layout_threads(cores), &never_stopped)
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
    let reply = match placement {
        Placement::Settled => settled(&request, None),
        Placement::Seeded => seeded_answer(&request, None),
    };
    reply.map_err(|error| format!("the layout request was refused: {error}"))
}
