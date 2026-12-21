//! `layout`: one map request that carries its graph in, its reply out, through the entry point the
//! app's command calls. `serve` answers a request about a folder it holds the same way.

use std::io::Read;

use map_layout::wire::{LAYOUT_REQUEST_BYTES_MAX, WireError, layout_threads};
use map_model::MapRows;
use map_model::wire::{answer as answer_request, seeded_answer};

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

/// The request on `input`, and no byte after it.
fn request_on(input: &mut dyn Read) -> Result<Vec<u8>, String> {
    let cut_short = |error| format!("could not read the request: {error}");
    let mut length = [0; size_of::<u32>()];
    input.read_exact(&mut length).map_err(cut_short)?;
    let length = u32::from_le_bytes(length) as usize;
    if length > LAYOUT_REQUEST_BYTES_MAX {
        return Err(format!(
            "the layout request is larger than {LAYOUT_REQUEST_BYTES_MAX} bytes"
        ));
    }
    let mut request = vec![0; length];
    input.read_exact(&mut request).map_err(cut_short)?;
    Ok(request)
}

/// The reply to the request on `input`: the request's length as four little-endian bytes, then the
/// request, refused past [`LAYOUT_REQUEST_BYTES_MAX`] bytes before any of it is read. The end of
/// `input` is never waited for, because it may never be seen: `askLayoutProgramSync`
/// (`scripts/design/look/layout-program.mjs`) says why. O(request bytes) to read, then the layout's own cost.
pub(crate) fn answer(input: &mut dyn Read, placement: &Placement) -> Result<Vec<u8>, String> {
    let request = request_on(input)?;
    let reply = match placement {
        Placement::Settled => settled(&request, None),
        Placement::Seeded => seeded_answer(&request, None),
    };
    reply.map_err(|error| format!("the layout request was refused: {error}"))
}
