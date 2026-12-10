//! The wire against the case table both sides read (`tests/fixtures/flat-layout-wire-cases.json`;
//! the TypeScript side is `tests/contract/flat-layout-wire.contract.test.ts`): every request case
//! decodes to its values and encodes to its bytes, every reply likewise, every malformed body is
//! refused for its reason without a panic, and every golden sent through `wire::answer` comes back
//! as the positions `layout_flat_graph` gives, narrowed to `f32`.
//!
//! The table's bytes and replies are written by `print_the_case_table`; after a deliberate change
//! to the format or the layout, run it and replace the file with what it prints.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::collections::HashMap;

use map_layout::wire::{
    answer, decode_reply, decode_request, encode_reply, encode_request, request_key, seeded_answer,
    Outcome, Reply, ReplyCluster, ReplyItem, Request, WireError, MAX_DOMAINS, MAX_ROUNDS,
};
use map_layout::{
    layout_flat_graph, AreaPx, Bounds, Capability, CapabilityDependency, DialModel, Domain,
    DomainFlow, FittedScales, Frame, LayoutTokens, Pins, Point, Title,
};
use serde_json::{json, Value};

mod golden_input;

const TABLE: &str = include_str!("../../../../tests/fixtures/flat-layout-wire-cases.json");

/// Counts the bytes each thread asks the allocator for, so a test can bound what one decode takes.
struct CountingAllocator;

thread_local! {
    static ALLOCATED: Cell<usize> = const { Cell::new(0) };
}

// SAFETY: every call is passed to `System` unchanged; the count is a thread-local `Cell` with no
// destructor, which allocates nothing and cannot be reached after it is gone.
unsafe impl GlobalAlloc for CountingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let _ = ALLOCATED.try_with(|count| count.set(count.get() + layout.size()));
        // SAFETY: the caller's contract for `alloc` is `System.alloc`'s.
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        // SAFETY: `ptr` came from `System.alloc` with this `layout`.
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static COUNTING: CountingAllocator = CountingAllocator;

/// The bytes this thread allocated while `f` ran, freed ones included: a bound on its peak.
fn allocated_by<T>(f: impl FnOnce() -> T) -> usize {
    let before = ALLOCATED.with(Cell::get);
    let _ = std::hint::black_box(f());
    ALLOCATED.with(Cell::get) - before
}

/// What one decode may allocate: the reader's copy budget of 16 bytes a body byte, its lists and
/// maps, and a fixed floor for the empty containers.
fn allocation_bound(body: &[u8]) -> usize {
    64 * body.len() + 64 * 1024
}

fn never() -> bool {
    false
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Vec<u8> {
    (0..text.len())
        .step_by(2)
        .map(|k| u8::from_str_radix(&text[k..k + 2], 16).unwrap())
        .collect()
}

fn text(v: &Value) -> String {
    v.as_str().unwrap().to_string()
}

fn texts(v: &Value) -> Vec<String> {
    v.as_array().unwrap().iter().map(text).collect()
}

fn number(v: &Value) -> f64 {
    v.as_f64().unwrap()
}

fn rounds(v: &Value) -> u32 {
    u32::try_from(v.as_u64().unwrap()).unwrap()
}

fn tokens_of(v: &Value) -> LayoutTokens {
    LayoutTokens {
        cap_spacing: number(&v["capSpacing"]),
        domain_clearance: number(&v["domainClearance"]),
        cluster_gap: number(&v["clusterGap"]),
        hub_clearance: number(&v["hubClearance"]),
        aspect: number(&v["aspect"]),
        element_pitch: number(&v["elementPitch"]),
        element_hole: number(&v["elementHole"]),
        orphan_pitch: number(&v["orphanPitch"]),
        flow_weight: number(&v["flowWeight"]),
        anchor_weight: number(&v["anchorWeight"]),
        anchor_reach: number(&v["anchorReach"]),
        domain_iterations: rounds(&v["domainIterations"]),
        capability_iterations: rounds(&v["capabilityIterations"]),
        relax_rounds: rounds(&v["relaxRounds"]),
        title_drop_px: number(&v["titleDropPx"]),
        title_half_px: number(&v["titleHalfPx"]),
    }
}

fn titles_of(v: &Value) -> HashMap<String, Title> {
    v.as_array()
        .unwrap()
        .iter()
        .map(|row| {
            (
                text(&row[0]),
                Title {
                    half_width_px: number(&row[1]),
                    top_px: number(&row[2]),
                    bottom_px: number(&row[3]),
                },
            )
        })
        .collect()
}

fn points_of(v: &Value) -> HashMap<String, Point> {
    v.as_array()
        .unwrap()
        .iter()
        .map(|row| {
            (
                text(&row[0]),
                Point {
                    x: number(&row[1]),
                    y: number(&row[2]),
                },
            )
        })
        .collect()
}

fn fitted_of(v: &Value) -> Option<FittedScales> {
    (!v.is_null()).then(|| FittedScales {
        world_per_px: number(&v["worldPerPx"]),
        member_world_per_px: number(&v["memberWorldPerPx"]),
        area_width_px: v["areaWidthPx"].as_f64(),
        area_height_px: v["areaHeightPx"].as_f64(),
    })
}

fn fitted_json(f: Option<&FittedScales>) -> Value {
    f.map_or(Value::Null, |f| {
        json!({
            "worldPerPx": f.world_per_px,
            "memberWorldPerPx": f.member_world_per_px,
            "areaWidthPx": f.area_width_px,
            "areaHeightPx": f.area_height_px,
        })
    })
}

fn request_of(v: &Value) -> Request {
    let frame = &v["frame"];
    let pins = &v["pins"];
    Request {
        number: u32::try_from(v["requestNumber"].as_u64().unwrap()).unwrap(),
        tokens: tokens_of(&v["tokens"]),
        frame: (!frame.is_null()).then(|| Frame {
            area_px: (!frame["areaPx"].is_null()).then(|| AreaPx {
                width: number(&frame["areaPx"]["width"]),
                height: number(&frame["areaPx"]["height"]),
            }),
            titles: titles_of(&frame["titles"]),
            compact_titles: (!frame["compactTitles"].is_null())
                .then(|| titles_of(&frame["compactTitles"])),
            cap_disc_px: number(&frame["capDiscPx"]),
            hub_px: number(&frame["hubPx"]),
        }),
        model: DialModel {
            project_id: v["projectId"].as_str().map(str::to_string),
            domains: v["domains"]
                .as_array()
                .unwrap()
                .iter()
                .map(|d| Domain {
                    id: text(&d["id"]),
                    capability_ids: texts(&d["capabilityIds"]),
                    direct_element_ids: texts(&d["directElementIds"]),
                })
                .collect(),
            capabilities: v["capabilities"]
                .as_array()
                .unwrap()
                .iter()
                .map(|c| Capability {
                    id: text(&c["id"]),
                    element_ids: texts(&c["elementIds"]),
                })
                .collect(),
            flows: v["flows"]
                .as_array()
                .unwrap()
                .iter()
                .map(|f| DomainFlow {
                    a: text(&f["a"]),
                    b: text(&f["b"]),
                    total: number(&f["total"]),
                })
                .collect(),
            capability_dependencies: v["capabilityDependencies"]
                .as_array()
                .unwrap()
                .iter()
                .map(|d| CapabilityDependency {
                    from: text(&d["from"]),
                    to: text(&d["to"]),
                    from_domain: text(&d["fromDomain"]),
                    to_domain: text(&d["toDomain"]),
                })
                .collect(),
            orphan_ids: texts(&v["orphanIds"]),
        },
        order: texts(&v["order"]),
        pins: (!pins.is_null()).then(|| Pins {
            positions: points_of(&pins["positions"]),
            seeds: points_of(&pins["seeds"]),
            compact_titles: pins["compactTitles"].as_bool().unwrap(),
            fitted_at: fitted_of(&pins["fittedAt"]),
        }),
    }
}

fn reply_json(r: &Reply) -> Value {
    json!({
        "requestNumber": r.number,
        "outcome": match r.outcome { Outcome::Settled => "settled", Outcome::Seeded => "seeded" },
        "durationUs": r.duration_us,
        "compactTitles": r.compact_titles,
        "fittedAt": fitted_json(r.fitted_at.as_ref()),
        "extent": {
            "minX": r.extent.min_x, "minY": r.extent.min_y,
            "maxX": r.extent.max_x, "maxY": r.extent.max_y,
        },
        "positions": r.positions.iter()
            .map(|(id, x, y)| json!([id, f64::from(*x), f64::from(*y)]))
            .collect::<Vec<_>>(),
        "clusters": r.clusters.iter().map(|c| json!({
            "domainId": c.domain_id,
            "footprint": c.footprint,
            "items": c.items.iter().map(|item| json!({
                "id": item.id,
                "x": f64::from(item.x),
                "y": f64::from(item.y),
                "elementIds": item.element_ids,
            })).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
        "orphanIds": r.orphan_ids,
    })
}

fn narrow(v: &Value) -> f32 {
    let wide = number(v);
    let narrow = wide as f32;
    assert_eq!(f64::from(narrow), wide, "{wide} is not an f32 widened");
    narrow
}

fn reply_of(v: &Value) -> Reply {
    let e = &v["extent"];
    Reply {
        number: u32::try_from(v["requestNumber"].as_u64().unwrap()).unwrap(),
        outcome: match v["outcome"].as_str().unwrap() {
            "settled" => Outcome::Settled,
            "seeded" => Outcome::Seeded,
            other => panic!("no outcome {other}"),
        },
        duration_us: u32::try_from(v["durationUs"].as_u64().unwrap()).unwrap(),
        compact_titles: v["compactTitles"].as_bool().unwrap(),
        fitted_at: fitted_of(&v["fittedAt"]),
        extent: Bounds {
            min_x: number(&e["minX"]),
            min_y: number(&e["minY"]),
            max_x: number(&e["maxX"]),
            max_y: number(&e["maxY"]),
        },
        positions: v["positions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| (text(&row[0]), narrow(&row[1]), narrow(&row[2])))
            .collect(),
        clusters: v["clusters"]
            .as_array()
            .unwrap()
            .iter()
            .map(|c| ReplyCluster {
                domain_id: text(&c["domainId"]),
                footprint: number(&c["footprint"]),
                items: c["items"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|item| ReplyItem {
                        id: item["id"].as_str().map(str::to_string),
                        x: narrow(&item["x"]),
                        y: narrow(&item["y"]),
                        element_ids: texts(&item["elementIds"]),
                    })
                    .collect(),
            })
            .collect(),
        orphan_ids: texts(&v["orphanIds"]),
    }
}

/// A reply with its duration, bytes 6 to 9, set to zero: the one field that differs run to run.
fn without_duration(mut bytes: Vec<u8>) -> Vec<u8> {
    for b in &mut bytes[6..10] {
        *b = 0;
    }
    bytes
}

fn table() -> Value {
    serde_json::from_str(TABLE).unwrap()
}

#[test]
fn every_request_case_decodes_to_its_values_and_encodes_to_its_bytes() {
    let table = table();
    for case in table["requests"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let request = request_of(&case["request"]);
        let bytes = unhex(case["hex"].as_str().unwrap());
        assert_eq!(
            hex(&encode_request(&request)),
            case["hex"],
            "{name}: encoded"
        );
        let (decoded, ids) = decode_request(&bytes).unwrap();
        assert_eq!(decoded, request, "{name}: decoded");
        assert_eq!(ids, texts(&case["ids"]), "{name}: string table");
    }
}

#[test]
fn every_reply_case_decodes_to_its_values_and_encodes_to_its_bytes() {
    let table = table();
    for case in table["requests"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let ids = texts(&case["ids"]);
        for which in ["reply", "seededReply"] {
            let reply = &case[which];
            let bytes = unhex(reply["hex"].as_str().unwrap());
            let decoded = decode_reply(&bytes, &ids).unwrap();
            assert_eq!(
                reply_json(&decoded),
                reply["value"],
                "{name}: {which} decoded"
            );
            assert_eq!(
                hex(&encode_reply(&reply_of(&reply["value"]), &ids).unwrap()),
                reply["hex"],
                "{name}: {which} encoded"
            );
        }
    }
}

#[test]
fn every_request_case_is_answered_with_its_reply_and_its_seeded_reply() {
    let table = table();
    for case in table["requests"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let bytes = unhex(case["hex"].as_str().unwrap());
        for threads in [1, 6] {
            let settled = without_duration(answer(&bytes, threads, &never).unwrap());
            assert_eq!(hex(&settled), case["reply"]["hex"], "{name} on {threads}");
        }
        let seeded = without_duration(seeded_answer(&bytes).unwrap());
        assert_eq!(hex(&seeded), case["seededReply"]["hex"], "{name}: seeded");
    }
}

#[test]
fn every_malformed_request_is_refused_for_its_reason() {
    let table = table();
    for case in table["malformedRequests"].as_array().unwrap() {
        let bytes = unhex(case["hex"].as_str().unwrap());
        match decode_request(&bytes) {
            Err(WireError::Malformed { at, reason }) => {
                assert_eq!(reason, case["reason"], "{}", case["name"]);
                assert_eq!(Some(at as u64), case["at"].as_u64(), "{}", case["name"]);
            }
            other => panic!("{}: {other:?}", case["name"]),
        }
        assert!(
            matches!(answer(&bytes, 1, &never), Err(WireError::Malformed { .. })),
            "{}: answered",
            case["name"]
        );
    }
}

#[test]
fn every_malformed_reply_is_refused_for_its_reason() {
    let table = table();
    for case in table["malformedReplies"].as_array().unwrap() {
        let bytes = unhex(case["hex"].as_str().unwrap());
        match decode_reply(&bytes, &texts(&case["ids"])) {
            Err(WireError::Malformed { at, reason }) => {
                assert_eq!(reason, case["reason"], "{}", case["name"]);
                assert_eq!(Some(at as u64), case["at"].as_u64(), "{}", case["name"]);
            }
            other => panic!("{}: {other:?}", case["name"]),
        }
    }
}

#[test]
fn two_requests_that_differ_only_in_number_differ_only_in_bytes_1_to_4_and_share_a_key() {
    let mut request = request_of(&table()["requests"][1]["request"]);
    let first = encode_request(&request);
    request.number = request.number.wrapping_add(0x0101_0101);
    let second = encode_request(&request);
    assert_eq!(first.len(), second.len());
    let differing: Vec<usize> = (0..first.len())
        .filter(|&k| first[k] != second[k])
        .collect();
    assert_eq!(differing, vec![1, 2, 3, 4]);
    assert_eq!(request_key(&first), request_key(&second));
    request.tokens.cap_spacing += 1.0;
    assert_ne!(request_key(&first), request_key(&encode_request(&request)));
}

#[test]
fn every_round_count_up_to_the_limit_is_read() {
    let mut request = request_of(&table()["requests"][0]["request"]);
    request.tokens.domain_iterations = MAX_ROUNDS;
    request.tokens.capability_iterations = MAX_ROUNDS;
    request.tokens.relax_rounds = 0;
    let (decoded, _) = decode_request(&encode_request(&request)).unwrap();
    assert_eq!(decoded, request);
}

/// A map of `MAX_DOMAINS` empty domains is read; one more is refused before any is copied, so no
/// body can ask for the O(D²) domain passes past that size.
#[test]
fn more_domains_than_a_map_draws_are_refused() {
    let with_domains = |count: usize| {
        let mut request = request_of(&table()["requests"][0]["request"]);
        let ids: Vec<String> = (0..count).map(|k| format!("domain:{k}")).collect();
        request.model.domains = ids
            .iter()
            .map(|id| Domain {
                id: id.clone(),
                capability_ids: Vec::new(),
                direct_element_ids: Vec::new(),
            })
            .collect();
        request.order = ids;
        encode_request(&request)
    };
    assert!(decode_request(&with_domains(MAX_DOMAINS)).is_ok());
    assert!(matches!(
        decode_request(&with_domains(MAX_DOMAINS + 1)),
        Err(WireError::Malformed {
            reason: "more domains than a map draws",
            ..
        })
    ));
}

/// Every prefix of a full request, the request with each byte set to `0xff` or `0`, and every
/// malformed case is read or refused without a panic, allocating at most `allocation_bound` of
/// its length.
#[test]
fn a_cut_or_corrupted_request_is_refused_without_a_panic_or_a_large_allocation() {
    let table = table();
    let within_bound = |body: &[u8], what: &str| {
        let used = allocated_by(|| decode_request(body));
        assert!(
            used <= allocation_bound(body),
            "{what}: {used} bytes for a body of {}",
            body.len()
        );
    };
    for case in table["malformedRequests"].as_array().unwrap() {
        within_bound(
            &unhex(case["hex"].as_str().unwrap()),
            case["name"].as_str().unwrap(),
        );
    }
    for case in table["requests"].as_array().unwrap() {
        let bytes = unhex(case["hex"].as_str().unwrap());
        for end in 0..bytes.len() {
            assert!(decode_request(&bytes[..end]).is_err(), "prefix {end}");
            within_bound(&bytes[..end], "a prefix");
        }
        for k in 0..bytes.len() {
            for byte in [0xff, 0] {
                let mut corrupted = bytes.clone();
                corrupted[k] = byte;
                within_bound(&corrupted, "a corrupted byte");
            }
        }
    }
}

fn golden_request(case: &golden_input::Case) -> Request {
    Request {
        number: 3,
        tokens: case.tokens,
        frame: case.frame.clone(),
        model: case.model.clone(),
        order: case.order.clone(),
        pins: case.pins.clone(),
    }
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
fn golden_through_the_wire(case: &golden_input::Case) -> Reply {
    let name = case.name;
    let bytes = encode_request(&golden_request(case));
    let (_, ids) = decode_request(&bytes).unwrap();
    let reply = decode_reply(&answer(&bytes, 6, &never).unwrap(), &ids).unwrap();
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

#[test]
fn every_golden_through_the_wire_gives_the_direct_layout_narrowed_to_f32() {
    for &name in golden_input::CASES {
        let case = golden_input::read_case(name);
        let request = golden_request(&case);
        let (decoded, _) = decode_request(&encode_request(&request)).unwrap();
        assert_eq!(decoded, request, "{name}: the request crossed unchanged");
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
    let case = golden_input::read_case("synth-20000");
    assert!(case.expected.ids.len() >= FULL_COMPARISON_BELOW);
    golden_through_the_wire(&case);
}

/// A pinned position crosses back unchanged: an `f32` widened to `f64` and narrowed again is the
/// same `f32`, so a picture remembered from a reply is the picture the next reply keeps.
#[test]
fn a_pinned_position_survives_the_round_trip() {
    let case = golden_input::read_case("pinned-refit");
    let pins = case.pins.clone().unwrap();
    let bytes = encode_request(&golden_request(&case));
    let (_, ids) = decode_request(&bytes).unwrap();
    let reply = decode_reply(&answer(&bytes, 1, &never).unwrap(), &ids).unwrap();
    let mut checked = 0;
    for (id, x, y) in &reply.positions {
        if let Some(pin) = pins.positions.get(id) {
            assert_eq!((pin.x as f32, pin.y as f32), (*x, *y), "{id}");
            checked += 1;
        }
    }
    assert!(checked > 0);
}

fn malformed(name: &str, bytes: &[u8]) -> Value {
    let Err(WireError::Malformed { at, reason }) = decode_request(bytes) else {
        panic!("{name}: not refused");
    };
    json!({ "name": name, "hex": hex(bytes), "at": at, "reason": reason })
}

fn malformed_reply(name: &str, bytes: &[u8], ids: &[String]) -> Value {
    let Err(WireError::Malformed { at, reason }) = decode_reply(bytes, ids) else {
        panic!("{name}: not refused");
    };
    json!({ "name": name, "ids": ids, "hex": hex(bytes), "at": at, "reason": reason })
}

fn spliced(bytes: &[u8], at: usize, cut: usize, insert: &[u8]) -> Vec<u8> {
    let mut out = bytes[..at].to_vec();
    out.extend_from_slice(insert);
    out.extend_from_slice(&bytes[at + cut..]);
    out
}

/// Offsets in the empty request (`nothing to place`): tokens, frame flag, string count, project
/// flag, domain count.
const TOKENS_AT: usize = 5;
const FRAME_FLAG_AT: usize = TOKENS_AT + 16 * 8;
const STRING_COUNT_AT: usize = FRAME_FLAG_AT + 1;
const PROJECT_FLAG_AT: usize = STRING_COUNT_AT + 4;
const DOMAIN_COUNT_AT: usize = PROJECT_FLAG_AT + 1;

fn malformed_requests(table: &Value) -> Vec<Value> {
    let empty = request_of(&table["requests"][0]["request"]);
    let base = encode_request(&empty);
    let token = |k: usize, value: f64| spliced(&base, TOKENS_AT + 8 * k, 8, &value.to_le_bytes());
    let with = |edit: &dyn Fn(&mut Request)| {
        let mut request = empty.clone();
        edit(&mut request);
        encode_request(&request)
    };
    let domain = |id: &str, capabilities: &[&str]| Domain {
        id: id.to_string(),
        capability_ids: capabilities.iter().map(|c| c.to_string()).collect(),
        direct_element_ids: Vec::new(),
    };
    let max = u32::MAX.to_le_bytes();
    let mut string_twice = 2_u32.to_le_bytes().to_vec();
    string_twice.extend_from_slice(&[1, 0, 0, 0, b'a', 1, 0, 0, 0, b'a']);
    vec![
        malformed("another wire version", &spliced(&base, 0, 1, &[2])),
        malformed("a body that ends early", &base[..100]),
        malformed(
            "a string count of u32::MAX",
            &spliced(&base, STRING_COUNT_AT, 4, &max),
        ),
        malformed(
            "a domain count of u32::MAX",
            &spliced(&base, DOMAIN_COUNT_AT, 4, &max),
        ),
        malformed(
            "a project id outside the string table",
            &spliced(&base, PROJECT_FLAG_AT, 1, &[1, 0, 0, 0, 0]),
        ),
        malformed(
            "a string that is not UTF-8",
            &spliced(&base, STRING_COUNT_AT, 4, &[1, 0, 0, 0, 1, 0, 0, 0, 0xff]),
        ),
        malformed(
            "a string table naming an id twice",
            &spliced(&base, STRING_COUNT_AT, 4, &string_twice),
        ),
        malformed("a token that is not finite", &token(0, f64::NAN)),
        malformed("an infinite token", &token(4, f64::INFINITY)),
        malformed("a fractional iteration count", &token(11, 400.5)),
        malformed(
            "an iteration count past the limit",
            &token(12, f64::from(MAX_ROUNDS + 1)),
        ),
        malformed("a negative round count", &token(13, -1.0)),
        malformed("a frame flag of 2", &spliced(&base, FRAME_FLAG_AT, 1, &[2])),
        malformed("a byte after the end", &[base.as_slice(), &[0]].concat()),
        malformed(
            "a domain named twice",
            &with(&|r| r.model.domains = vec![domain("d", &[]), domain("d", &[])]),
        ),
        malformed(
            "a capability listed by two domains",
            &with(&|r| r.model.domains = vec![domain("d", &["c"]), domain("e", &["c"])]),
        ),
        malformed(
            "a capability entry given twice",
            &with(&|r| {
                let c = Capability {
                    id: "c".to_string(),
                    element_ids: Vec::new(),
                };
                r.model.capabilities = vec![c.clone(), c];
            }),
        ),
        malformed(
            "an order naming a domain twice",
            &with(&|r| r.order = vec!["d".to_string(), "d".to_string()]),
        ),
        malformed(
            "one long id named many times",
            &with(&|r| r.model.orphan_ids = vec!["a".repeat(1000); 400]),
        ),
    ]
}

/// Offsets in a settled reply with fitted scales and both area sides: the first position's x.
const FIRST_X_AT: usize = 1 + 4 + 1 + 4 + 1 + (1 + 8 + 8 + 9 + 9) + 4 * 8 + 4 + 4;

fn malformed_replies(cases: &[Value]) -> Vec<Value> {
    let empty = unhex(cases[0]["reply"]["hex"].as_str().unwrap());
    let full = unhex(cases[1]["reply"]["hex"].as_str().unwrap());
    let ids = texts(&cases[1]["ids"]);
    let max = u32::MAX.to_le_bytes();
    let position_count_at = FIRST_X_AT - 8;
    vec![
        malformed_reply("another wire version", &spliced(&full, 0, 1, &[2]), &ids),
        malformed_reply("an outcome of 2", &spliced(&full, 5, 1, &[2]), &ids),
        malformed_reply("a body that ends early", &full[..full.len() - 1], &ids),
        malformed_reply(
            "a byte after the end",
            &[full.as_slice(), &[0]].concat(),
            &ids,
        ),
        malformed_reply(
            "a position count of u32::MAX",
            &spliced(&full, position_count_at, 4, &max),
            &ids,
        ),
        malformed_reply(
            "a position that is not finite",
            &spliced(&full, FIRST_X_AT, 4, &f32::NAN.to_le_bytes()),
            &ids,
        ),
        malformed_reply("an id outside the string table", &full, &ids[..1]),
        malformed_reply(
            "a compact-titles flag of 2",
            &spliced(&empty, 10, 1, &[2]),
            &[],
        ),
    ]
}

/// Prints the case table from its request values: `cargo test --manifest-path
/// src-tauri/Cargo.toml -p map-layout --test wire -- --ignored --exact print_the_case_table
/// --nocapture`, then the lines between the markers replace the file.
#[test]
#[ignore = "writes the case table after a deliberate change"]
fn print_the_case_table() {
    let source = table();
    let cases: Vec<Value> = source["requests"]
        .as_array()
        .unwrap()
        .iter()
        .map(|case| {
            let bytes = encode_request(&request_of(&case["request"]));
            let (_, ids) = decode_request(&bytes).unwrap();
            let reply = |answered: Vec<u8>| {
                let answered = without_duration(answered);
                json!({
                    "hex": hex(&answered),
                    "value": reply_json(&decode_reply(&answered, &ids).unwrap()),
                })
            };
            json!({
                "name": case["name"],
                "request": case["request"],
                "ids": ids,
                "hex": hex(&bytes),
                "reply": reply(answer(&bytes, 1, &never).unwrap()),
                "seededReply": reply(seeded_answer(&bytes).unwrap()),
            })
        })
        .collect();
    let out = json!({
        "about": source["about"],
        "requests": cases,
        "malformedRequests": malformed_requests(&source),
        "malformedReplies": malformed_replies(&cases),
    });
    println!("----- table");
    println!("{}", serde_json::to_string_pretty(&out).unwrap());
    println!("----- end");
}
