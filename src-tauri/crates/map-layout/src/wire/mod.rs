//! The bytes a layout's settings and its reply cross in, and the answer to both views. A request
//! begins with the view ([`View`]), its number and the graph, which `map-model` reads
//! (`map-model/src/wire`); what follows is the view's own part, stated here for the Flat map and in
//! `hex.rs` for the board. The TypeScript side is `src/shared/lib/open-vault/view-layout/`, and
//! `tests/fixtures/map-wire-cases.json` holds cases both sides must read and write byte for
//! byte.
//!
//! Little-endian. A flag is one byte, 0 or 1, and an optional value is a flag followed by the value
//! when it is 1. An id is a `u32` place in the request's table of ids. Every number is finite.
//!
//! The Flat part: the 19 layout tokens as `f64` in the field order of
//! [`LayoutTokens`](crate::LayoutTokens) (TypeScript's `TOKEN_ORDER`), the three counts whole
//! numbers up to [`MAX_ROUNDS`]; an optional frame: an optional area (`f64` width, height), `f64`
//! cap disc px and hub px, `u32` title count, each an id and `f64` half width, top and bottom px,
//! then an optional list of name-row titles in the same shape; then optional pins: `u32` count of
//! positions, each an id and `f64` x, y; seeds in the same shape; a compact-titles flag; optional
//! fitted scales; `u32` count of drawn names, each a box of `f64` min x, min y, max x, max y. Map
//! entries are written in id order.
//!
//! Fitted scales: `f64` world per px, `f64` member world per px, optional `f64` area width and
//! optional `f64` area height.
//!
//! The Flat reply: `u8` view; `u32` number; `u8` outcome (0 settled, 1 seeded); `u32` duration in
//! µs (bytes 6 to 9); compact-titles flag; optional fitted scales; extent as `f64` min x, min y,
//! max x, max y; `u32` position count, each an id and `f32` x, y (12 bytes) in placement order;
//! `u32` cluster count, each a domain id, `f64` footprint, `u32` item count, each an id or
//! `0xFFFFFFFF` for the domain's direct item, `f32` x, y, a `u32` count and element ids in
//! laid-out order; `u32` count and orphan ids in laid-out order; `u32` count and the ids of the
//! domains without room for what is new in them.

pub mod bytes;
mod hex;
mod reply;
mod settings;

use std::fmt;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::time::Instant;

pub use hex::{HexSettings, answer_hex, read_hex_settings};
pub use reply::{Outcome, Reply, ReplyCluster, ReplyItem, decode_reply, encode_reply};
pub use settings::{FlatSettings, MAX_DOMAINS, MAX_ROUNDS, read_settings, write_settings};

use self::bytes::Writer;
use crate::stop::Stopped;
use crate::{DialModel, layout_flat_graph_unless_stopped, seeded_flat_layout};

/// What byte 0 of a message names. A view whose format changes takes a byte no other ever had: 1
/// and 2 named the Flat map and the board whose requests carried their own model, 3 the retired 3D
/// tree, 4, 6 and 8 the Flat map, the model and the branch that knew one project, 9 the Flat map
/// whose reply named no crowded domain, 11 the branch that said how a crowd is set out; none of
/// them is given again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum View {
    Flat,
    Hex,
    /// What every view is drawn from, without a layout (`map-model/src/wire`).
    Model,
    /// Neural's cloud.
    Neural,
    /// What no Flat layout draws: an open branch, and a map without a domain.
    Branch,
}

impl View {
    pub const ALL: [Self; 5] = [
        Self::Flat,
        Self::Hex,
        Self::Model,
        Self::Neural,
        Self::Branch,
    ];

    pub const fn tag(self) -> u8 {
        match self {
            Self::Flat => 12,
            Self::Hex => 5,
            Self::Model => 10,
            Self::Neural => 7,
            Self::Branch => 13,
        }
    }

    pub fn of(tag: u8) -> Option<Self> {
        Self::ALL.into_iter().find(|view| view.tag() == tag)
    }
}

/// What a reply writes where an entry names no concept, tile or node.
pub const NONE: u32 = u32::MAX;

/// How every reply but the Flat one begins: the view, the number, 0 where the Flat reply holds its
/// outcome, and the duration.
pub fn begin_reply(view: View, number: u32, started: Instant) -> Writer {
    let mut out = Writer::default();
    out.u8(view.tag());
    out.u32(number);
    out.u8(0);
    out.u32(duration_us(started));
    out
}

/// The largest request body a caller reads: 19 times the largest real one known, the 20,000-file
/// golden (`synth-20000`: 11,000 concepts) with its graph and every position pinned.
pub const LAYOUT_REQUEST_BYTES_MAX: usize = 8 * 1024 * 1024;

/// Cores a layout leaves to the WebView and the app's main thread, and the most it takes.
const CORES_LEFT_BESIDE_A_LAYOUT: usize = 2;
const LAYOUT_THREADS_MAX: usize = 16;

/// The threads one layout runs on given the machine's cores: `available_cores − 2`, at least 1 and
/// at most 16. A reply's positions do not depend on it.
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
            Self::Malformed { at, reason } => write!(f, "malformed at byte {at}: {reason}"),
            Self::Stopped => f.write_str("stopped"),
            Self::Failed => f.write_str("no finite picture"),
        }
    }
}

impl std::error::Error for WireError {}

fn duration_us(started: Instant) -> u32 {
    u32::try_from(started.elapsed().as_micros()).unwrap_or(u32::MAX)
}

/// Everything one Flat layout needs. `ids` is the table its reply names concepts by.
#[derive(Clone, Debug, PartialEq)]
pub struct FlatRequest {
    pub number: u32,
    pub model: DialModel,
    pub order: Vec<String>,
    pub settings: FlatSettings,
    pub ids: Vec<String>,
}

/// The seeded placement's reply, or `Failed` when even it panics or is not finite.
fn seeded_reply(request: &FlatRequest, started: Instant) -> Result<Vec<u8>, WireError> {
    let FlatSettings { tokens, frame, .. } = &request.settings;
    let layout = catch_unwind(AssertUnwindSafe(|| {
        seeded_flat_layout(&request.model, &request.order, tokens, frame.as_ref())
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
    encode_reply(&reply, &request.ids)
}

/// The settled Flat layout on up to `threads` threads, `stopped` asked between units of work. More
/// than [`MAX_DOMAINS`] domains are refused before any is compared with another. A layout that
/// panics or gives a number that is not finite is answered with the seeded placement and outcome
/// `Seeded`; a stopped one with `Stopped`, never with a picture.
pub fn answer_flat(
    request: &FlatRequest,
    threads: usize,
    stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    refuse_too_many(request.model.domains.len())?;
    let started = Instant::now();
    let FlatSettings {
        tokens,
        frame,
        pins,
    } = &request.settings;
    let settled = catch_unwind(AssertUnwindSafe(|| {
        layout_flat_graph_unless_stopped(
            &request.model,
            &request.order,
            tokens,
            pins.as_ref(),
            frame.as_ref(),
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
                encode_reply(&reply, &request.ids)
            } else {
                seeded_reply(request, started)
            }
        }
        Err(_) => seeded_reply(request, started),
    }
}

/// The reply a failed Flat layout gets, on demand: the seeded placement with outcome `Seeded`.
pub fn seeded_answer(request: &FlatRequest) -> Result<Vec<u8>, WireError> {
    refuse_too_many(request.model.domains.len())?;
    seeded_reply(request, Instant::now())
}

/// A layout compares domains with one another, so no folder may ask for more than [`MAX_DOMAINS`].
fn refuse_too_many(domains: usize) -> Result<(), WireError> {
    if domains > MAX_DOMAINS {
        return Err(WireError::Malformed {
            at: 0,
            reason: "more domains than a map draws",
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::layout_threads;

    #[test]
    fn a_layout_leaves_two_cores_and_takes_one_to_sixteen() {
        for (cores, threads) in [(0, 1), (1, 1), (3, 1), (4, 2), (8, 6), (18, 16), (24, 16)] {
            assert_eq!(layout_threads(cores), threads, "{cores} cores");
        }
    }
}
