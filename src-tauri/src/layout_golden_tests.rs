//! A layout as the app settles it, against the golden of `map-layout`. It stands in the app, whose tests
//! alone read a number back to the exact double (`float_roundtrip`): the crates cut from it share one
//! build of what stands below them without that.

use map_layout::wire::{Outcome, answer_flat, decode_reply};
use tauri::async_runtime::block_on;

use crate::open_vault::{OpenVaultError, Pool, run_on};

/// The goldens `map-layout` keeps, with the digests of their positions' bits stored beside them,
/// so this lane holds the bytes the crate's own lane holds.
#[path = "../crates/map-layout/tests/golden_input/mod.rs"]
mod golden_input;

/// FNV-1a over the bits of every position in placement order, as the goldens' digests are.
fn digest_f32(positions: &[(String, f32, f32)]) -> u64 {
    positions
        .iter()
        .flat_map(|&(_, x, y)| [u64::from(x.to_bits()), u64::from(y.to_bits())])
        .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
            (h ^ b).wrapping_mul(0x100_0000_01b3)
        })
}

/// Stored beside the golden by `map-layout`'s own test on Linux; this one runs on macOS and
/// Windows, so the three hold the same bytes, and through the pool's own thread count.
#[test]
fn the_synth_2000_golden_answers_with_the_digest_stored_beside_it() {
    let case = golden_input::read_case("synth-2000");
    // The golden's one number a parser without `float_roundtrip` reads 1 ULP low, as 44.8.
    let compact = case
        .frame
        .as_ref()
        .and_then(|frame| frame.compact_titles.as_ref());
    assert_eq!(
        compact.map(|titles| titles["domain:dom-0"].half_width_px.to_bits()),
        Some(44.800_000_000_000_004_f64.to_bits())
    );
    let request = golden_input::flat_request(&case, 3);
    let ids = request.ids.clone();
    let answered = block_on(run_on(Pool::Layout, move || {
        let reply = answer_flat(&request, Pool::Layout.threads(), &|| false);
        reply.map_err(|_| OpenVaultError::LayoutFailed)
    }));
    let reply = decode_reply(&answered.unwrap(), &ids).unwrap();
    assert_eq!(reply.number, 3);
    assert_eq!(reply.outcome, Outcome::Settled);
    let placed: Vec<&str> = reply.positions.iter().map(|(id, ..)| id.as_str()).collect();
    let expected: Vec<&str> = case.expected.ids.iter().map(String::as_str).collect();
    assert_eq!(placed, expected);
    assert_eq!(digest_f32(&reply.positions), case.digest_f32);
}
