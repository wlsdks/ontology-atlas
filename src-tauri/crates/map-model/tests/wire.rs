//! Every map request against the case table both languages read (`tests/fixtures/map-wire-cases.json`;
//! the TypeScript side is `tests/contract/map-wire.contract.test.ts`): each is written to its bytes
//! and answered with its reply, whichever way its graph comes; every malformed body is refused for
//! its reason without a panic or a large allocation.
//!
//! `print_the_case_table` writes the table from its request values; after a deliberate change to
//! the format or the layout, run it and replace the file with what it prints.
#![allow(
    clippy::indexing_slicing,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::collections::HashMap;

use map_layout::hex::{BoardRecord, Cell as HexCell};
use map_layout::wire::bytes::{Reader, Writer};
use map_layout::wire::{
    FlatSettings, MAX_DOMAINS, NONE, Outcome, Reply, View, WireError, decode_reply, write_settings,
};
use map_layout::{AreaPx, Bounds, FittedScales, Frame, LayoutTokens, Pins, Point, Title};
use map_model::wire::{
    GraphSource, HeldGraph, answer, graph_source, seeded_answer, write_carried, write_held,
};
use map_model::{Concept, ConceptKind, MapGraph, MapRows};
use serde_json::{Value, json};

mod support;

const TABLE: &str = include_str!("../../../../tests/fixtures/map-wire-cases.json");

/// Counts the bytes each thread asks the allocator for, so a test can bound what one request takes.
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

/// The bytes this thread allocated while `work` ran, freed ones included: a bound on its peak.
fn allocated_by<T>(work: impl FnOnce() -> T) -> usize {
    let before = ALLOCATED.with(Cell::get);
    let _ = std::hint::black_box(work());
    ALLOCATED.with(Cell::get) - before
}

fn never() -> bool {
    false
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &Value) -> Vec<u8> {
    let text = text.as_str().expect("hex is a string");
    let byte = |at| u8::from_str_radix(&text[at..at + 2], 16).expect("two hex digits");
    (0..text.len()).step_by(2).map(byte).collect()
}

fn table() -> Value {
    serde_json::from_str(TABLE).expect("the case table is JSON")
}

fn cases(table: &Value) -> &Vec<Value> {
    table["requests"].as_array().expect("the table's requests")
}

fn rows(value: &Value) -> &Vec<Value> {
    value.as_array().expect("a list")
}

fn text(value: &Value) -> String {
    value.as_str().expect("a string").to_string()
}

fn texts(value: &Value) -> Vec<String> {
    rows(value).iter().map(text).collect()
}

fn number(value: &Value) -> f64 {
    value.as_f64().expect("a number")
}

fn whole<T: TryFrom<i64, Error: std::fmt::Debug>>(value: &Value) -> T {
    T::try_from(value.as_i64().expect("a whole number")).expect("a number in range")
}

fn rows_of(request: &Value) -> MapRows {
    let concepts: Vec<support::ConceptRow> =
        serde_json::from_value(request["concepts"].clone()).expect("concept rows");
    let relations: Vec<support::RelationRow> =
        serde_json::from_value(request["relations"].clone()).expect("relation rows");
    MapRows {
        concepts: support::concepts(&concepts),
        relations: support::relations(&relations),
    }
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
        domain_iterations: whole(&v["domainIterations"]),
        capability_iterations: whole(&v["capabilityIterations"]),
        relax_rounds: whole(&v["relaxRounds"]),
        title_drop_px: number(&v["titleDropPx"]),
        title_half_px: number(&v["titleHalfPx"]),
        project_channel_px: number(&v["projectChannelPx"]),
        project_block_air_px: number(&v["projectBlockAirPx"]),
        project_held_px: number(&v["projectHeldPx"]),
    }
}

fn titles_of(v: &Value) -> HashMap<String, Title> {
    let title = |row: &Value| Title {
        half_width_px: number(&row[1]),
        top_px: number(&row[2]),
        bottom_px: number(&row[3]),
    };
    rows(v)
        .iter()
        .map(|row| (text(&row[0]), title(row)))
        .collect()
}

fn points_of(v: &Value) -> HashMap<String, Point> {
    let point = |row: &Value| Point {
        x: number(&row[1]),
        y: number(&row[2]),
    };
    rows(v)
        .iter()
        .map(|row| (text(&row[0]), point(row)))
        .collect()
}

fn flat_settings(v: &Value) -> FlatSettings {
    let (frame, pins) = (&v["frame"], &v["pins"]);
    let fitted = &pins["fittedAt"];
    FlatSettings {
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
        pins: (!pins.is_null()).then(|| Pins {
            positions: points_of(&pins["positions"]),
            seeds: points_of(&pins["seeds"]),
            compact_titles: pins["compactTitles"].as_bool().expect("a flag"),
            fitted_at: (!fitted.is_null()).then(|| FittedScales {
                world_per_px: number(&fitted["worldPerPx"]),
                member_world_per_px: number(&fitted["memberWorldPerPx"]),
                area_width_px: fitted["areaWidthPx"].as_f64(),
                area_height_px: fitted["areaHeightPx"].as_f64(),
            }),
            names: (rows(&pins["names"]).iter())
                .map(|row| Bounds {
                    min_x: number(&row["minX"]),
                    min_y: number(&row["minY"]),
                    max_x: number(&row["maxX"]),
                    max_y: number(&row["maxY"]),
                })
                .collect(),
        }),
    }
}

/// A board's record as rows of `[id, q, r]`.
fn record_of(kept: &Value) -> BoardRecord<'_> {
    let place = |row: &'_ Value| HexCell::new(whole(&row[1]), whole(&row[2]));
    BoardRecord {
        reg: whole(&kept["reg"]),
        seeds: rows(&kept["seeds"])
            .iter()
            .map(|row| (row[0].as_str().expect("an id"), place(row)))
            .collect(),
        cells: rows(&kept["cells"])
            .iter()
            .map(|row| (row[0].as_str().expect("an id"), place(row)))
            .collect(),
    }
}

/// The places a view's part names its ids by: the concepts, then the ids met beside them.
struct PlaceTable {
    ids: Vec<String>,
    concepts: usize,
}

impl PlaceTable {
    fn place(&mut self, id: &str) -> u32 {
        let known = self.ids.iter().position(|known| known == id);
        let at = known.unwrap_or_else(|| {
            self.ids.push(id.to_string());
            self.ids.len() - 1
        });
        u32::try_from(at).expect("a short table")
    }
}

fn view_of(request: &Value) -> View {
    match request["view"].as_str() {
        Some("flat") => View::Flat,
        Some("hex") => View::Hex,
        Some("model") => View::Model,
        Some("neural") => View::Neural,
        Some("branch") => View::Branch,
        other => panic!("no view {other:?}"),
    }
}

fn held_of(request: &Value) -> Option<HeldGraph<'_>> {
    let held = &request["held"];
    (!held.is_null()).then(|| HeldGraph {
        open_id: whole(&held["openId"]),
        revision: whole(&held["revision"]),
        language: held["language"].as_str().expect("a language"),
    })
}

fn write_rings(part: &mut Writer, v: &Value) {
    for ring in ["domain", "capability", "element"] {
        part.f64(number(&v["rings"][ring]));
    }
    for tier in ["project", "domain", "capability", "element"] {
        part.f64(number(&v["radii"][tier]));
    }
    part.u32(whole(&v["fanMost"]));
    let structures = ["disc", "fan", "ring", "column"];
    let at = (0_u8..).zip(structures);
    let (byte, _) = at
        .into_iter()
        .find(|(_, name)| v["structure"] == *name)
        .expect("a structure");
    part.u8(byte);
}

/// `{ dial }`, `{ branch }` whose members are `[id, parent, depth]`, or `{ map }` whose concepts are
/// `[parent, folded]`.
fn write_branch(part: &mut Writer, settings: &Value, table: &mut PlaceTable) {
    if let Some(dial) = settings.get("dial") {
        part.u8(0);
        for pitch in ["pitch", "orphanPitch", "spiralC", "spiralK0"] {
            part.f64(number(&dial[pitch]));
        }
    } else if let Some(branch) = settings.get("branch") {
        part.u8(1);
        write_rings(part, branch);
        for first in rows(&branch["fill"]) {
            part.f64(number(first));
        }
        let members = rows(&branch["members"]);
        part.count(members.len());
        for member in members {
            part.u32(table.place(&text(&member[0])));
            let parent = members.iter().position(|other| other[0] == member[1]);
            part.u32(parent.map_or(NONE, |at| u32::try_from(at).expect("a short list")));
            part.u32(whole(&member[2]));
        }
    } else {
        let map = &settings["map"];
        part.u8(2);
        write_rings(part, map);
        part.flag(map["foldsOpen"].as_bool().expect("a flag"));
        let concepts = rows(&map["concepts"]);
        part.count(concepts.len());
        for concept in concepts {
            let parent = concept[0].as_str();
            part.u32(parent.map_or(NONE, |id| table.place(id)));
            part.flag(concept[1].as_bool().expect("a flag"));
        }
    }
}

/// The bytes the WebView writes for a request, and the table its reply names concepts by.
fn written(request: &Value) -> (Vec<u8>, Vec<String>) {
    let map = rows_of(request);
    let concepts = map.concepts.len();
    let mut table = PlaceTable {
        ids: map.concepts.iter().map(|c| c.id.to_string()).collect(),
        concepts,
    };
    let scope: Option<Vec<u32>> = (!request["scope"].is_null()).then(|| {
        let ids = texts(&request["scope"]);
        ids.iter().map(|id| table.place(id)).collect()
    });
    let view = view_of(request);
    let settings = &request["settings"];
    let mut part = Writer::default();
    match view {
        View::Flat => write_settings(&mut part, &flat_settings(settings), &mut |id| {
            table.place(id)
        }),
        View::Hex => {
            part.f64(number(&settings["aspect"]));
            let kept = &settings["kept"];
            part.flag(!kept.is_null());
            if !kept.is_null() {
                let record = record_of(kept);
                part.u32(record.reg);
                for places in [&record.seeds, &record.cells] {
                    part.count(places.len());
                    for (id, cell) in places {
                        part.u32(table.place(id));
                        part.i32(cell.q);
                        part.i32(cell.r);
                    }
                }
            }
        }
        View::Branch => write_branch(&mut part, settings, &mut table),
        View::Model | View::Neural => {}
    }
    let beside: Vec<&str> = table.ids[table.concepts..]
        .iter()
        .map(String::as_str)
        .collect();
    let number = u32::try_from(request["number"].as_u64().expect("a number")).expect("a u32");
    let mut out = match held_of(request) {
        Some(held) => write_held(view, number, held, concepts, scope.as_deref(), &beside),
        None => write_carried(view, number, &map, scope.as_deref(), &beside),
    };
    out.bytes.extend_from_slice(&part.bytes);
    (out.bytes, table.ids)
}

/// The rows a held request's folder has, for a request that names one.
fn held_rows(request: &Value) -> Option<MapRows> {
    (!request["held"].is_null()).then(|| rows_of(request))
}

/// A reply with its duration, bytes 6 to 9, set to zero: the one field that differs run to run.
fn without_duration(mut bytes: Vec<u8>) -> Vec<u8> {
    bytes[6..10].fill(0);
    bytes
}

fn flat_reply_json(reply: &Reply) -> Value {
    let fitted = reply.fitted_at.map(|f| {
        json!({
            "worldPerPx": f.world_per_px, "memberWorldPerPx": f.member_world_per_px,
            "areaWidthPx": f.area_width_px, "areaHeightPx": f.area_height_px,
        })
    });
    let e = &reply.extent;
    json!({
        "requestNumber": reply.number,
        "outcome": match reply.outcome { Outcome::Settled => "settled", Outcome::Seeded => "seeded" },
        "durationUs": reply.duration_us,
        "compactTitles": reply.compact_titles,
        "fittedAt": fitted,
        "extent": { "minX": e.min_x, "minY": e.min_y, "maxX": e.max_x, "maxY": e.max_y },
        "positions": reply.positions.iter()
            .map(|(id, x, y)| json!([id, f64::from(*x), f64::from(*y)]))
            .collect::<Vec<_>>(),
        "clusters": reply.clusters.iter().map(|c| json!({
            "domainId": c.domain_id,
            "footprint": c.footprint,
            "items": c.items.iter().map(|item| json!({
                "id": item.id,
                "x": f64::from(item.x),
                "y": f64::from(item.y),
                "elementIds": item.element_ids,
            })).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
        "orphanIds": reply.orphan_ids,
        "crowded": reply.crowded,
    })
}

/// Every column of a cloud, its concepts called by their ids.
fn neural_reply_json(reply: &[u8], ids: &[String]) -> Result<Value, WireError> {
    let mut read = Reader::new(&reply[10..]);
    let count = read.count(5 * 4)?;
    let mut axis = || {
        (0..count)
            .map(|_| read.f32().map(f64::from))
            .collect::<Result<Vec<_>, _>>()
    };
    let (x, y, z) = (axis()?, axis()?, axis()?);
    let id = |place: u32| ids.get(usize::try_from(place).ok()?);
    let mut column = |length: usize| {
        (0..length)
            .map(|_| read.u32())
            .collect::<Result<Vec<_>, _>>()
    };
    let clusters = column(count)?;
    let dependencies = column(count)?;
    let length = column(1)?[0];
    let domains = column(usize::try_from(length).expect("a short reply"))?;
    read.end()?;
    Ok(json!({
        "x": x, "y": y, "z": z,
        "clusters": clusters.into_iter().map(id).collect::<Vec<_>>(),
        "dependencies": dependencies,
        "domains": domains.into_iter().map(id).collect::<Vec<_>>(),
    }))
}

fn branch_value(request: &Value, reply: &[u8], ids: &[String]) -> Value {
    let mut read = Reader::new(&reply[10..]);
    let value = read_branch(request, &mut read, ids).expect("a branch's reply");
    read.end().expect("the end of the reply");
    value
}

fn read_branch(request: &Value, read: &mut Reader<'_>, ids: &[String]) -> Result<Value, WireError> {
    let point = |read: &mut Reader<'_>| Ok([read.f64()?, read.f64()?]);
    if request["settings"].get("dial").is_none() {
        let places: Result<Vec<_>, WireError> = (0..read.count(16)?).map(|_| point(read)).collect();
        return Ok(json!(places?));
    }
    let id = |at: u32| (at != NONE).then(|| ids[at as usize].as_str());
    let preview_rows = read.u32()?;
    let extent = [read.f64()?, read.f64()?, read.f64()?, read.f64()?];
    let (loose, radius) = (point(read)?, read.f64()?);
    let mut clusters = Vec::new();
    for _ in 0..read.u32()? {
        let (domain, chip, rightward) = (id(read.u32()?), point(read)?, read.flag()?);
        let (pair, corridor, footprint) = (read.u32()?, read.f64()?, read.f64()?);
        let mut items = Vec::new();
        for _ in 0..read.u32()? {
            items.push(json!([id(read.u32()?), point(read)?]));
        }
        clusters.push(json!({
            "domainId": domain, "chip": chip, "side": if rightward { 1 } else { -1 }, "pair": pair,
            "corridorX": corridor, "footprint": footprint, "items": items,
        }));
    }
    let mut places = Vec::new();
    for _ in 0..read.u32()? {
        places.push(json!([id(read.u32()?), point(read)?]));
    }
    let model = read.count(1)?;
    for _ in 0..model {
        read.u8()?;
    }
    Ok(json!({
        "previewRows": preview_rows, "extent": extent, "loose": { "centre": loose, "radius": radius },
        "clusters": clusters, "places": places, "modelBytes": model,
    }))
}

/// What a reply says, as the WebView reads it: a Flat layout, a cloud, a branch's places, or the
/// model as the crate makes it of the request's concepts; a board's is left to the tests that draw one.
fn value_of(request: &Value, reply: &[u8], ids: &[String]) -> Value {
    match view_of(request) {
        View::Flat => flat_reply_json(&decode_reply(reply, ids).expect("a Flat reply")),
        View::Branch => branch_value(request, reply, ids),
        View::Neural => neural_reply_json(reply, ids).expect("a Neural reply"),
        View::Hex => Value::Null,
        View::Model => {
            let mut map = rows_of(request);
            if !request["scope"].is_null() {
                let scope = texts(&request["scope"]);
                let inside = |id: &str| scope.iter().any(|one| one == id);
                map.concepts.retain(|c| inside(&c.id));
                map.relations.retain(|r| inside(&r.from) && inside(&r.to));
            }
            let graph = MapGraph::new(map.concepts, map.relations);
            serde_json::to_value(graph.model()).expect("a model is JSON")
        }
    }
}

#[test]
fn each_request_is_written_to_its_bytes_and_answered_with_its_reply() {
    for case in cases(&table()) {
        let (name, request) = (&case["name"], &case["request"]);
        let (bytes, ids) = written(request);
        assert_eq!(hex(&bytes), case["hex"], "{name}: written");
        assert_eq!(ids, texts(&case["ids"]), "{name}: table");
        for threads in [1, 6] {
            let reply = answer(&bytes, held_rows(request), threads, &never).expect("an answer");
            let reply = without_duration(reply);
            assert_eq!(hex(&reply), case["reply"]["hex"], "{name} on {threads}");
            assert_eq!(
                value_of(request, &reply, &ids),
                case["reply"]["value"],
                "{name}"
            );
        }
        if case["seededReply"].is_null() {
            continue;
        }
        let seeded = seeded_answer(&bytes, held_rows(request)).expect("a seeded answer");
        assert_eq!(
            hex(&without_duration(seeded)),
            case["seededReply"]["hex"],
            "{name}: seeded"
        );
    }
}

/// The folder Rust holds and the same graph carried by the request give one picture: nothing on
/// the map moves when the last file of a folder is read.
#[test]
fn a_held_folder_and_the_same_graph_carried_give_the_same_reply() {
    for case in cases(&table()) {
        let mut other = case["request"].clone();
        other["held"] = if other["held"].is_null() {
            json!({ "openId": 1, "revision": 2, "language": "en" })
        } else {
            Value::Null
        };
        let (bytes, _) = written(&other);
        let reply = answer(&bytes, held_rows(&other), 1, &never).expect("an answer");
        assert_eq!(
            hex(&without_duration(reply)),
            case["reply"]["hex"],
            "{}",
            case["name"]
        );
    }
}

#[test]
fn a_request_names_the_folder_it_asks_about_before_anything_is_read() {
    for case in cases(&table()) {
        let request = &case["request"];
        let expected = held_of(request).map_or(GraphSource::Carried, GraphSource::Held);
        assert_eq!(graph_source(&unhex(&case["hex"])), Ok(expected));
    }
}

/// The page drew one number of concepts and Rust holds another: their places would name other
/// concepts, so the request is refused instead of drawn wrong.
#[test]
fn a_folder_that_draws_another_number_of_concepts_is_refused() {
    let table = table();
    let case = &cases(&table)[2];
    let mut rows = held_rows(&case["request"]).expect("a held case");
    rows.concepts.pop();
    let bytes = unhex(&case["hex"]);
    assert!(matches!(
        answer(&bytes, Some(rows), 1, &never),
        Err(WireError::Malformed {
            reason: "the folder draws another number of concepts",
            ..
        })
    ));
    assert!(matches!(
        answer(&bytes, None, 1, &never),
        Err(WireError::Malformed {
            reason: "no folder is held",
            ..
        })
    ));
}

#[test]
fn every_malformed_request_is_refused_for_its_reason() {
    let table = table();
    for case in rows(&table["malformedRequests"]) {
        let bytes = unhex(&case["hex"]);
        match answer(&bytes, None, 1, &never) {
            Err(WireError::Malformed { at, reason }) => {
                assert_eq!(reason, case["reason"], "{}", case["name"]);
                assert_eq!(Some(at as u64), case["at"].as_u64(), "{}", case["name"]);
            }
            other => panic!("{}: {other:?}", case["name"]),
        }
    }
}

#[test]
fn a_stopped_layout_answers_stopped_and_a_model_is_made_at_once() {
    for case in cases(&table()) {
        let request = &case["request"];
        // Nothing to place ends before the first check.
        if rows(&request["concepts"]).is_empty() {
            continue;
        }
        let answered = answer(&unhex(&case["hex"]), held_rows(request), 1, &|| true);
        let stopped = answered == Err(WireError::Stopped);
        assert_eq!(stopped, view_of(request) != View::Model, "{}", case["name"]);
    }
}

#[test]
fn more_domains_than_a_layout_compares_are_refused() {
    let many = |domains: usize| {
        let concept = |at: usize| Concept {
            id: format!("{at:04}").into(),
            name: "".into(),
            kind: ConceptKind::Domain,
        };
        let rows = MapRows {
            concepts: (0..domains).map(concept).collect(),
            relations: Vec::new(),
        };
        let mut out = write_carried(View::Hex, 1, &rows, None, &[]);
        out.f64(1.35);
        out.flag(false);
        answer(&out.bytes, None, 1, &never)
    };
    assert!(many(MAX_DOMAINS).is_ok());
    assert!(matches!(
        many(MAX_DOMAINS + 1),
        Err(WireError::Malformed { .. })
    ));
}

/// Every prefix of each request and each of its bytes set to 0xff or 0 is answered or refused
/// without a panic. What reading one may hold is bounded by its length: the layout itself is kept
/// out by a byte after the end, which only a whole reading refuses.
#[test]
fn a_cut_or_corrupted_request_is_refused_without_a_panic_or_a_large_allocation() {
    let within = |body: &[u8], rows: Option<MapRows>, what: &str| {
        let held = rows.as_ref().map_or(0, |rows| rows.concepts.len());
        let used = allocated_by(|| answer(body, rows, 1, &never));
        let bound = 64 * body.len() + 64 * 1024 + 1024 * held;
        assert!(used <= bound, "{what}: {used} bytes of {bound}");
    };
    for case in cases(&table()) {
        let request = &case["request"];
        let bytes = unhex(&case["hex"]);
        for end in 0..bytes.len() {
            let cut = &bytes[..end];
            assert!(answer(cut, held_rows(request), 1, &never).is_err(), "{end}");
            within(cut, held_rows(request), "a prefix");
        }
        let ended = [&bytes[..], &[0]].concat();
        for at in 0..bytes.len() {
            for byte in [0xff, 0] {
                let mut corrupted = ended.clone();
                corrupted[at] = byte;
                within(&corrupted, held_rows(request), "a corrupted byte");
            }
        }
    }
}

fn spliced(bytes: &[u8], at: usize, cut: usize, insert: &[u8]) -> Vec<u8> {
    [&bytes[..at], insert, &bytes[at + cut..]].concat()
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn malformed_requests(table: &Value) -> Vec<Value> {
    let bytes = |request: &Value| written(request).0;
    let empty = bytes(&cases(table)[0]["request"]);
    let shop = bytes(&cases(table)[1]["request"]);
    let board = bytes(&cases(table)[6]["request"]);
    let model = bytes(&cases(table)[8]["request"]);
    let of_branch: Vec<&Value> = (cases(table).iter().map(|case| &case["request"]))
        .filter(|request| view_of(request) == View::Branch)
        .collect();
    let [dial_case, branch_case, map_case] = of_branch[..] else {
        panic!("the table holds a dial, a branch and a map's rings, in that order");
    };
    let [dial, branch, map] = [dial_case, branch_case, map_case].map(bytes);
    let shape = dial.len() - 4 * 8 - 1;
    // Each list ends its request: three `u32` a member, a `u32` and a flag a concept.
    let (member, concept) = (branch.len() - 12, map.len() - 5);
    let concepts_of_map = rows(&map_case["concepts"]).len();
    let structure = map.len() - 5 * concepts_of_map - 4 - 1 - 1;
    // The empty request: the view, the number, the graph and its two counts, no scope, no ids.
    let (source, concepts, relations, scope, beside, tokens) = (5, 6, 10, 14, 15, 19);
    // The empty request's head, with a dial's part after it.
    let nothing = [&[11][..], &empty[1..tokens], &dial[shape..]].concat();
    let token = |k: usize, value: f64| spliced(&empty, tokens + 8 * k, 8, &value.to_le_bytes());
    let max = u32::MAX.to_le_bytes();
    let one = 1_u32.to_le_bytes();
    let twice = [&2_u32.to_le_bytes()[..], &one, b"a", &one, b"a"].concat();
    // Two concepts of one id, each with an empty name and the project's kind.
    let same = [&one[..], b"a", &[0; 4], &[0]].concat();
    let same = [&2_u32.to_le_bytes()[..], &same, &same].concat();
    let cases = [
        ("a view of a retired format", spliced(&empty, 0, 1, &[4])),
        ("a view no format names", spliced(&empty, 0, 1, &[0xff])),
        ("a graph no format names", spliced(&empty, source, 1, &[2])),
        (
            "a folder no caller holds",
            spliced(&empty, source, 1, &[&[0][..], &[0; 12]].concat()),
        ),
        ("a body that ends early", empty[..100].to_vec()),
        (
            "a concept count of u32::MAX",
            spliced(&empty, concepts, 4, &max),
        ),
        (
            "a relation count of u32::MAX",
            spliced(&empty, relations, 4, &max),
        ),
        ("a concept named twice", spliced(&empty, concepts, 4, &same)),
        (
            "a scope past the concepts",
            spliced(&empty, scope, 1, &[&[1][..], &one, &[0; 4]].concat()),
        ),
        (
            "an id beside the concepts named twice",
            spliced(&empty, beside, 4, &twice),
        ),
        (
            "an id that is not UTF-8",
            spliced(&empty, beside, 4, &[&one[..], &one, &[0xff]].concat()),
        ),
        ("a token that is not finite", token(0, f64::NAN)),
        ("an infinite token", token(4, f64::INFINITY)),
        ("a fractional iteration count", token(11, 400.5)),
        ("an iteration count past the limit", token(12, 1001.0)),
        ("a negative round count", token(13, -1.0)),
        (
            "a frame flag of 2",
            spliced(&empty, tokens + 19 * 8, 1, &[2]),
        ),
        ("a byte after the end", [&empty[..], &[0]].concat()),
        (
            "a kind no format names",
            spliced(&shop, 6 + 4 + 4 + 19 + 4 + 8, 1, &[4]),
        ),
        (
            "a relation no format names",
            spliced(&model, model.len() - 2, 1, &[6]),
        ),
        (
            "a relation past the concepts",
            spliced(&model, model.len() - 6, 4, &max),
        ),
        (
            "a board in a room without a width",
            spliced(&board, board.len() - 9, 8, &[0; 8]),
        ),
        (
            "a board's kept flag of 2",
            spliced(&board, board.len() - 1, 1, &[2]),
        ),
        ("a branch no format names", spliced(&dial, shape, 1, &[3])),
        (
            "a dial without a pitch",
            spliced(&dial, shape + 1, 8, &[0; 8]),
        ),
        ("a dial of nothing", nothing),
        (
            "a member past the concepts",
            spliced(&branch, member, 4, &max),
        ),
        (
            "a parent past a branch's members",
            spliced(&branch, member + 4, 4, &1000_u32.to_le_bytes()),
        ),
        (
            "a structure no format names",
            spliced(&map, structure, 1, &[4]),
        ),
        (
            "a map's rings without one of its concepts",
            spliced(
                &map[..map.len() - 5],
                structure + 2,
                4,
                &u32::try_from(concepts_of_map - 1)
                    .expect("a short map")
                    .to_le_bytes(),
            ),
        ),
        (
            "a concept's parent past the concepts",
            spliced(&map, concept, 4, &1000_u32.to_le_bytes()),
        ),
    ];
    let refused = |(name, bytes): &(&str, Vec<u8>)| {
        let Err(WireError::Malformed { at, reason }) = answer(bytes, None, 1, &never) else {
            panic!("{name}: not refused");
        };
        json!({ "name": name, "hex": hex(bytes), "at": at, "reason": reason })
    };
    cases.iter().map(refused).collect()
}

/// Malformed Flat replies, for the WebView's reader.
fn malformed_replies(cases: &[Value]) -> Vec<Value> {
    let full = unhex(&cases[1]["reply"]["hex"]);
    let ids = texts(&cases[1]["ids"]);
    let position_count_at = 1 + 4 + 1 + 4 + 1 + (1 + 8 + 8 + 9 + 9) + 4 * 8;
    let first_x_at = position_count_at + 4 + 4;
    let cases = [
        ("another format", spliced(&full, 0, 1, &[1]), &ids[..]),
        ("an outcome of 2", spliced(&full, 5, 1, &[2]), &ids[..]),
        (
            "a body that ends early",
            full[..full.len() - 1].to_vec(),
            &ids[..],
        ),
        ("a byte after the end", [&full[..], &[0]].concat(), &ids[..]),
        (
            "a position count of u32::MAX",
            spliced(&full, position_count_at, 4, &u32::MAX.to_le_bytes()),
            &ids[..],
        ),
        (
            "a position that is not finite",
            spliced(&full, first_x_at, 4, &f32::NAN.to_le_bytes()),
            &ids[..],
        ),
        ("an id outside the string table", full.clone(), &ids[..1]),
        (
            "a compact-titles flag of 2",
            spliced(&full, 10, 1, &[2]),
            &ids[..],
        ),
    ];
    let refused = |(name, bytes, ids): &(&str, Vec<u8>, &[String])| {
        let Err(WireError::Malformed { at, reason }) = decode_reply(bytes, ids) else {
            panic!("{name}: not refused");
        };
        json!({ "name": name, "ids": ids, "hex": hex(bytes), "at": at, "reason": reason })
    };
    cases.iter().map(refused).collect()
}

/// Prints the case table from its request values: `cargo test --manifest-path
/// src-tauri/Cargo.toml -p map-model --test wire -- --ignored --exact print_the_case_table
/// --nocapture`, then the lines between the markers replace the file.
#[test]
#[ignore = "writes the case table after a deliberate change"]
fn print_the_case_table() {
    let source = table();
    let filled = |case: &Value| {
        let request = &case["request"];
        let (bytes, ids) = written(request);
        let reply = |answered: Result<Vec<u8>, WireError>| {
            let answered = without_duration(answered.expect("an answer"));
            json!({ "hex": hex(&answered), "value": value_of(request, &answered, &ids) })
        };
        let seeded = (view_of(request) == View::Flat)
            .then(|| reply(seeded_answer(&bytes, held_rows(request))));
        json!({
            "name": case["name"],
            "request": request,
            "ids": ids,
            "hex": hex(&bytes),
            "reply": reply(answer(&bytes, held_rows(request), 1, &never)),
            "seededReply": seeded,
        })
    };
    let requests: Vec<Value> = cases(&source).iter().map(filled).collect();
    let out = json!({
        "about": source["about"],
        "malformedRequests": malformed_requests(&source),
        "malformedReplies": malformed_replies(&requests),
        "requests": requests,
    });
    println!("----- table");
    println!(
        "{}",
        serde_json::to_string_pretty(&out).expect("the table is JSON")
    );
    println!("----- end");
}
