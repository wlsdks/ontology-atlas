//! The Flat layout behind its bytes: every golden asked as its caller asks it comes back as the
//! positions `layout_flat_graph` gives, narrowed to `f32`; a settings part reads back to its
//! values; and a reply cut or changed is refused for its reason. Whole requests, whose graph
//! `map-model` reads, are held to the table both languages share by `map-model/tests/wire.rs`.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use map_layout::layout_flat_graph;
use map_layout::wire::bytes::{Reader, Writer};
use map_layout::wire::{
    FlatSettings, MAX_DOMAINS, MAX_ROUNDS, Outcome, Reply, WireError, answer_flat, decode_reply,
    read_settings, seeded_answer, write_settings,
};
use map_layout::{DialModel, Domain};

mod golden_input;

use golden_input::{CASES, Case, flat_request, read_case};

fn never() -> bool {
    false
}

/// FNV-1a over the bits of every position in placement order, as the goldens' digests are.
fn digest_f32(positions: &[(String, f32, f32)]) -> u64 {
    positions
        .iter()
        .flat_map(|&(_, x, y)| [u64::from(x.to_bits()), u64::from(y.to_bits())])
        .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
            (h ^ b).wrapping_mul(0x100_0000_01b3)
        })
}

/// Goldens below this many concepts are also laid out directly and compared with the reply in
/// full; the larger one would take most of a minute in a debug build.
const FULL_COMPARISON_BELOW: usize = 3_000;

/// The reply to a golden's request: the concepts in the golden's order at the bits its digest
/// holds. Returns the reply for further checks.
fn golden_through_the_wire(case: &Case) -> Reply {
    let name = case.name;
    let request = flat_request(case, 3);
    let answered = answer_flat(&request, 6, &never).unwrap();
    let reply = decode_reply(&answered, &request.ids).unwrap();
    let placed: Vec<&str> = reply.positions.iter().map(|(id, ..)| id.as_str()).collect();
    let expected: Vec<&str> = case.expected.ids.iter().map(String::as_str).collect();
    assert_eq!(placed, expected, "{name}: concepts or their order");
    assert_eq!(
        digest_f32(&reply.positions),
        case.digest_f32,
        "{name}: digest"
    );
    reply
}

/// The settings written over a table of their own and read back.
fn crossed(settings: &FlatSettings) -> Result<FlatSettings, WireError> {
    let mut table: Vec<String> = Vec::new();
    let mut out = Writer::default();
    write_settings(&mut out, settings, &mut |id| {
        let at = table.iter().position(|known| known == id);
        let at = at.unwrap_or_else(|| {
            table.push(id.to_string());
            table.len() - 1
        });
        u32::try_from(at).unwrap()
    });
    read_settings(&mut Reader::new(&out.bytes), &table)
}

#[test]
fn every_golden_through_the_wire_gives_the_direct_layout_narrowed_to_f32() {
    for &name in CASES {
        let case = read_case(name);
        let settings = flat_request(&case, 3).settings;
        assert_eq!(
            crossed(&settings).unwrap(),
            settings,
            "{name}: the settings crossed unchanged"
        );
        if case.expected.ids.len() >= FULL_COMPARISON_BELOW {
            continue;
        }
        let reply = golden_through_the_wire(&case);
        let direct = layout_flat_graph(
            &case.model,
            &case.order,
            &case.tokens,
            case.pins.as_ref(),
            case.frame.as_ref(),
            1,
        );
        let expected = Reply::of_layout(3, Outcome::Settled, reply.duration_us, &direct);
        assert_eq!(reply, expected, "{name}");
    }
}

/// `cargo test --release -p map-layout --test wire -- --ignored --exact
/// the_largest_golden_through_the_wire_gives_its_digest`.
#[test]
#[ignore = "lays out 11,000 concepts; run it in a release build"]
fn the_largest_golden_through_the_wire_gives_its_digest() {
    let case = read_case("synth-20000");
    assert!(case.expected.ids.len() >= FULL_COMPARISON_BELOW);
    golden_through_the_wire(&case);
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "a wire reply holds single floats"
)]
fn single(number: f64) -> f32 {
    number as f32
}

/// A pinned position crosses back unchanged: an `f32` widened to `f64` and narrowed again is the
/// same `f32`, so a picture remembered from a reply is the picture the next reply keeps.
#[test]
fn a_pinned_position_survives_the_round_trip() {
    let case = read_case("pinned-refit");
    let pins = case.pins.clone().unwrap();
    let reply = golden_through_the_wire(&case);
    let mut checked = 0;
    for (id, x, y) in &reply.positions {
        if let Some(pin) = pins.positions.get(id) {
            assert_eq!((single(pin.x), single(pin.y)), (*x, *y), "{id}");
            checked += 1;
        }
    }
    assert!(checked > 0);
}

#[test]
fn every_round_count_up_to_the_limit_is_read() {
    let mut settings = flat_request(&read_case("one-empty-domain"), 1).settings;
    settings.tokens.domain_iterations = MAX_ROUNDS;
    settings.tokens.capability_iterations = MAX_ROUNDS;
    settings.tokens.relax_rounds = 0;
    assert_eq!(crossed(&settings).unwrap(), settings);
    settings.tokens.capability_iterations = MAX_ROUNDS + 1;
    assert!(matches!(
        crossed(&settings),
        Err(WireError::Malformed {
            reason: "an iteration count is not a whole number up to the limit",
            ..
        })
    ));
}

/// One domain more than a map draws is refused before any is compared with another, so no folder
/// can ask for the O(D²) domain passes past that size.
#[test]
fn more_domains_than_a_map_draws_are_refused() {
    let mut request = flat_request(&read_case("one-empty-domain"), 1);
    let ids: Vec<String> = (0..=MAX_DOMAINS).map(|k| format!("domain:{k}")).collect();
    let domain = |id: &String| Domain {
        id: id.clone(),
        capability_ids: Vec::new(),
        direct_element_ids: Vec::new(),
    };
    request.model = DialModel {
        domains: ids.iter().map(domain).collect(),
        capabilities: Vec::new(),
        flows: Vec::new(),
        capability_dependencies: Vec::new(),
        ..request.model
    };
    request.order.clone_from(&ids);
    let refused = Err(WireError::Malformed {
        at: 0,
        reason: "more domains than a map draws",
    });
    assert_eq!(answer_flat(&request, 1, &never), refused);
    assert_eq!(seeded_answer(&request), refused);
}

fn spliced(bytes: &[u8], at: usize, cut: usize, insert: &[u8]) -> Vec<u8> {
    [&bytes[..at], insert, &bytes[at + cut..]].concat()
}

/// Offsets in a settled reply with fitted scales and both area sides.
const FITTED_AT: usize = 1 + 4 + 1 + 4 + 1;
const POSITION_COUNT_AT: usize = FITTED_AT + (1 + 8 + 8 + 9 + 9) + 4 * 8;
const FIRST_X_AT: usize = POSITION_COUNT_AT + 4 + 4;

#[test]
fn a_reply_cut_or_changed_is_refused_for_its_reason() {
    let request = flat_request(&read_case("pinned-refit"), 3);
    let full = answer_flat(&request, 1, &never).unwrap();
    assert_eq!(full[FITTED_AT], 1, "the case needs fitted scales");
    let refused = |bytes: &[u8], ids: &[String]| match decode_reply(bytes, ids) {
        Err(WireError::Malformed { reason, .. }) => reason,
        other => panic!("not refused: {other:?}"),
    };
    let ids = &request.ids;
    for (reason, bytes) in [
        ("another wire version", spliced(&full, 0, 1, &[1])),
        (
            "an outcome the format does not name",
            spliced(&full, 5, 1, &[2]),
        ),
        ("a flag is neither 0 nor 1", spliced(&full, 10, 1, &[2])),
        ("the body ends early", full[..full.len() - 1].to_vec()),
        ("bytes follow the end", [&full[..], &[0]].concat()),
        (
            "a count is larger than the bytes left",
            spliced(&full, POSITION_COUNT_AT, 4, &u32::MAX.to_le_bytes()),
        ),
        (
            "a number is not finite",
            spliced(&full, FIRST_X_AT, 4, &f32::NAN.to_le_bytes()),
        ),
    ] {
        assert_eq!(refused(&bytes, ids), reason);
    }
    assert_eq!(
        refused(&full, &ids[..1]),
        "an id is outside the string table"
    );
}
