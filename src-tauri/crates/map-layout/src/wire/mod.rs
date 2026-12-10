//! The bytes one Flat layout request and its reply cross in. The app command, the layout program
//! and every test answer through [`answer`], so they cannot disagree. The TypeScript side is
//! `src/shared/lib/open-vault/flat-layout-wire.ts`; `tests/fixtures/flat-layout-wire-cases.json`
//! holds cases both sides must read and write byte for byte.
//!
//! Little-endian, version [`WIRE_VERSION`]. A flag is one byte, 0 or 1, and an optional value is a
//! flag followed by the value when it is 1. A string is a `u32` byte length and UTF-8. An id is a
//! `u32` position in the request's string table. Every number is finite.
//!
//! Request: `u8` version; `u32` number (bytes 1 to 4, left out of [`request_key`]); the 16 layout tokens as `f64` in the field order of
//! [`LayoutTokens`](crate::LayoutTokens) (TypeScript's `LAYOUT_KEYS` order), the three counts
//! whole numbers up to [`MAX_ROUNDS`]; a frame flag, and with a frame an
//! optional area (`f64` width, height) and `f64` cap disc px and hub px; `u32` string count and the
//! strings, no two equal; an optional project id; `u32` domain count, each an id, a `u32` count
//! and capability ids, a `u32` count and direct element ids; `u32` capability count, each an id,
//! a `u32` count and element ids; `u32` count and the domain order; `u32` flow count, each two ids
//! and `f64` total; `u32` dependency count, each from, to, from-domain and to-domain ids; `u32`
//! count and orphan ids; with a frame, `u32` title count, each an id and `f64` half width, top
//! and bottom px, then an optional list of name-row titles in the same shape; then optional pins:
//! `u32` count of positions, each an id and `f64` x, y; seeds in the same shape; a compact-titles
//! flag; optional fitted scales. A domain, a listed capability, a capability entry or an order
//! entry named twice is refused. Map entries are written in id order.
//!
//! Fitted scales: `f64` world per px, `f64` member world per px, optional `f64` area width and
//! optional `f64` area height.
//!
//! Reply: `u8` version; `u32` number; `u8` outcome (0 settled, 1 seeded); `u32` duration in µs
//! (bytes 6 to 9); compact-titles flag; optional fitted scales; extent as `f64` min x, min y,
//! max x, max y; `u32` position count, each an id and `f32` x, y (12 bytes) in placement order;
//! `u32` cluster count, each a domain id, `f64` footprint, `u32` item count, each an id or
//! `0xFFFFFFFF` for the domain's direct item, `f32` x, y, a `u32` count and element ids in
//! laid-out order; `u32` count and orphan ids in laid-out order.

mod bytes;
mod reply;
mod request;

use std::fmt;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::time::Instant;

pub use reply::{decode_reply, encode_reply, Outcome, Reply, ReplyCluster, ReplyItem};
pub use request::{decode_request, encode_request, request_key, Request, MAX_DOMAINS, MAX_ROUNDS};

use crate::stop::Stopped;
use crate::{layout_flat_graph_unless_stopped, seeded_flat_layout};

pub const WIRE_VERSION: u8 = 1;

/// The largest request body a caller reads. The largest real request, the 20,000-file golden
/// (`synth-20000`: 11,000 concepts), is 437,813 bytes; 8 MiB leaves 19 times that for a larger
/// folder. The worst 8 MiB body, one id named as often as the reader's copy budget allows, peaks
/// at 160 MB while it is read (measured, ids of 1 to 104 bytes).
pub const LAYOUT_REQUEST_BYTES_MAX: usize = 8 * 1024 * 1024;

/// Cores a layout leaves to the WebView and the app's main thread, and the most it takes.
const CORES_LEFT_BESIDE_A_LAYOUT: usize = 2;
const LAYOUT_THREADS_MAX: usize = 6;

/// The threads one layout runs on given the machine's cores: `available_cores − 2`, at least 1 and
/// at most 6. A reply's positions do not depend on it.
pub fn layout_threads(available_cores: usize) -> usize {
    available_cores
        .saturating_sub(CORES_LEFT_BESIDE_A_LAYOUT)
        .clamp(1, LAYOUT_THREADS_MAX)
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WireError {
    /// The bytes are not a message of this format; `at` is the byte offset reading reached. The
    /// reason names no id, so it can be logged.
    Malformed { at: usize, reason: &'static str },
    /// The caller's stop answered yes before the layout ended.
    Stopped,
    /// Neither the layout nor the seeded placement gave a picture whose numbers are all finite.
    Failed,
}

impl fmt::Display for WireError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            WireError::Malformed { at, reason } => write!(f, "malformed at byte {at}: {reason}"),
            WireError::Stopped => f.write_str("stopped"),
            WireError::Failed => f.write_str("no finite picture"),
        }
    }
}

impl std::error::Error for WireError {}

fn duration_us(started: Instant) -> u32 {
    u32::try_from(started.elapsed().as_micros()).unwrap_or(u32::MAX)
}

/// The seeded placement's reply, or `Failed` when even it panics or is not finite.
fn seeded_reply(request: &Request, ids: &[String], started: Instant) -> Result<Vec<u8>, WireError> {
    let layout = catch_unwind(AssertUnwindSafe(|| {
        seeded_flat_layout(
            &request.model,
            &request.order,
            &request.tokens,
            request.frame.as_ref(),
        )
    }))
    .map_err(|_| WireError::Failed)?;
    let reply = Reply::of_layout(
        request.number,
        Outcome::Seeded,
        duration_us(started),
        &layout,
    );
    if !reply.is_finite() {
        return Err(WireError::Failed);
    }
    encode_reply(&reply, ids)
}

/// Answers one request: the settled layout on up to `threads` threads, asking `stopped` between
/// units of work. A layout that panics or gives a number that is not finite is answered with the
/// seeded placement and outcome `Seeded`; a stopped one with `Stopped`, never with a picture.
pub fn answer(
    request_bytes: &[u8],
    threads: usize,
    stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    let (request, ids) = decode_request(request_bytes)?;
    let started = Instant::now();
    let settled = catch_unwind(AssertUnwindSafe(|| {
        layout_flat_graph_unless_stopped(
            &request.model,
            &request.order,
            &request.tokens,
            request.pins.as_ref(),
            request.frame.as_ref(),
            threads,
            stopped,
        )
    }));
    match settled {
        Ok(None) => Err(WireError::Stopped),
        Ok(Some(layout)) => {
            let reply = Reply::of_layout(
                request.number,
                Outcome::Settled,
                duration_us(started),
                &layout,
            );
            if reply.is_finite() {
                encode_reply(&reply, &ids)
            } else {
                seeded_reply(&request, &ids, started)
            }
        }
        Err(_) => seeded_reply(&request, &ids, started),
    }
}

/// The reply a failed layout gets, on demand: the seeded placement with outcome `Seeded`.
pub fn seeded_answer(request_bytes: &[u8]) -> Result<Vec<u8>, WireError> {
    let (request, ids) = decode_request(request_bytes)?;
    seeded_reply(&request, &ids, Instant::now())
}

#[cfg(test)]
mod tests {
    use super::layout_threads;

    #[test]
    fn a_layout_leaves_two_cores_and_takes_one_to_six() {
        for (cores, threads) in [(0, 1), (1, 1), (3, 1), (4, 2), (8, 6), (18, 6)] {
            assert_eq!(layout_threads(cores), threads, "{cores} cores");
        }
    }
}
