//! The branches and domainless maps the WebView's TypeScript laid out, held to the ones this crate
//! lays out of the same requests. The TypeScript is in Git at 089003db14, under
//! `src/widgets/ontology-map/` (`dial/layout.ts`, `dial/branches/layout.ts`,
//! `model/layout/layout.ts`, `model/realm/realm.ts`). The graphs are made up.
#![allow(
    clippy::indexing_slicing,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

mod support;

use std::collections::HashMap;

use map_layout::wire::bytes::{Reader, Writer};
use map_layout::wire::{NONE, View};
use map_model::wire::{answer, write_carried};
use map_model::{ConceptKind, MapRows};
use serde::Deserialize;

use support::{ConceptRow, RelationRow, concepts, recorded, relations};

/// Of the picture's larger side.
const TOLERANCE: f64 = 1e-6;

#[derive(Deserialize)]
struct Recorded {
    name: String,
    concepts: Vec<ConceptRow>,
    relations: Vec<RelationRow>,
    /// Each concept's parent, as a place.
    parents: Vec<Option<u32>>,
    folded: Vec<u32>,
    /// The places of a map on rings, by how a crowded parent's children are set out.
    whole: Vec<(u8, Vec<f64>)>,
    branches: Vec<RecordedBranch>,
}

#[derive(Deserialize)]
struct RecordedBranch {
    root: String,
    /// Place, parent's index in this list, depth.
    members: Vec<(u32, Option<u32>, u32)>,
    rings: Vec<f64>,
    dial: Option<RecordedDial>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordedDial {
    preview_rows: u32,
    extent: [f64; 4],
    /// Centre x, y and radius.
    orphans: [f64; 3],
    /// Domain, chip x, y, rightward, pair, corridor x, footprint, items.
    clusters: Vec<RecordedCluster>,
    places: Vec<(u32, f64, f64)>,
}

type RecordedCluster = (
    u32,
    f64,
    f64,
    u8,
    u32,
    f64,
    f64,
    Vec<(Option<u32>, f64, f64)>,
);

fn never() -> bool {
    false
}

fn settings(out: &mut Writer, structure: u8) {
    for value in [250.0, 145.0, 90.0, 30.0, 17.0, 11.0, 7.0] {
        out.f64(value);
    }
    out.u32(12);
    out.u8(structure);
}

/// A reply past its head.
fn reply(request: &Writer) -> Vec<u8> {
    let reply = answer(&request.bytes, None, 1, &never).expect("a layout");
    assert_eq!(reply[0], View::Branch.tag());
    reply[10..].to_vec()
}

fn numbers(reply: &[u8]) -> Vec<f64> {
    let mut read = Reader::new(reply);
    let count = read.count(16).expect("a count");
    let values = (0..2 * count)
        .map(|_| read.f64().expect("a place"))
        .collect();
    read.end().expect("nothing after the places");
    values
}

/// How far the farthest of `made` is from its record, as a share of the record's larger side.
fn drift(made: &[f64], recorded: &[f64], what: &str) -> f64 {
    assert_eq!(made.len(), recorded.len(), "{what}");
    let side = |axis: usize| {
        let values = || recorded.iter().skip(axis).step_by(2).copied();
        values().fold(f64::MIN, f64::max) - values().fold(f64::MAX, f64::min)
    };
    let far = (made.iter().zip(recorded)).fold(0.0_f64, |far, (a, b)| far.max((a - b).abs()));
    far / side(0).max(side(1)).max(1.0)
}

struct Case {
    rows: MapRows,
    recorded: Recorded,
}

impl Case {
    fn all(gzipped: &[u8]) -> Vec<Self> {
        let recorded: Vec<Recorded> = recorded(gzipped);
        let case = |recorded: Recorded| Self {
            rows: MapRows {
                concepts: concepts(&recorded.concepts),
                relations: relations(&recorded.relations),
            },
            recorded,
        };
        recorded.into_iter().map(case).collect()
    }

    fn map(&self, structure: u8) -> Vec<f64> {
        let mut request = write_carried(View::Branch, 1, &self.rows, None, &[]);
        request.u8(2);
        settings(&mut request, structure);
        request.flag(true);
        request.count(self.recorded.parents.len());
        for (at, parent) in (0_u32..).zip(&self.recorded.parents) {
            request.u32(parent.unwrap_or(NONE));
            request.flag(self.recorded.folded.binary_search(&at).is_ok());
        }
        numbers(&reply(&request))
    }

    fn rings(&self, branch: &RecordedBranch) -> Vec<f64> {
        let mut request = write_carried(View::Branch, 1, &self.rows, None, &[]);
        request.u8(1);
        settings(&mut request, 1);
        for first_ring in [130.0, 190.0, 250.0] {
            request.f64(first_ring);
        }
        request.count(branch.members.len());
        for &(place, parent, depth) in &branch.members {
            request.u32(place);
            request.u32(parent.unwrap_or(NONE));
            request.u32(depth);
        }
        numbers(&reply(&request))
    }

    fn dial(&self, branch: &RecordedBranch) -> Vec<u8> {
        let scope: Vec<u32> = branch.members.iter().map(|&(place, ..)| place).collect();
        let mut request = write_carried(View::Branch, 1, &self.rows, Some(&scope), &[]);
        request.u8(0);
        for value in PITCHES {
            request.f64(value);
        }
        reply(&request)
    }
}

/// The pitch, that of the loose concepts, and their spiral's c and k0, as the styles set them.
const PITCHES: [f64; 4] = [34.0, 0.5, 0.61, 4.5];

#[test]
fn a_map_without_a_dial_stands_where_it_stood() {
    let mut far = 0.0_f64;
    for case in Case::all(include_bytes!("goldens/radial.json.gz")) {
        let shown: Vec<bool> = (0_u32..)
            .zip(&case.recorded.parents)
            .map(|(at, _)| case.recorded.folded.binary_search(&at).is_err())
            .collect();
        let of_shown = |places: &[f64]| -> Vec<f64> {
            let pairs = places.chunks(2).zip(&shown);
            pairs
                .filter(|(_, shown)| **shown)
                .flat_map(|(at, _)| at.to_vec())
                .collect()
        };
        for (structure, recorded) in &case.recorded.whole {
            let what = format!("{} structure {structure}", case.recorded.name);
            let moved = drift(&of_shown(&case.map(*structure)), &of_shown(recorded), &what);
            far = far.max(moved);
        }
    }
    assert!(far < TOLERANCE, "{far:e}");
}

/// Opening a chip moves nothing, so what it shows may stand on nothing the map draws.
#[test]
fn a_folded_concept_stands_clear_of_every_other() {
    for case in Case::all(include_bytes!("goldens/radial.json.gz")) {
        let radius = |at: usize| match case.rows.concepts[at].kind {
            ConceptKind::Project => 30.0,
            ConceptKind::Domain => 17.0,
            ConceptKind::Capability => 11.0,
            ConceptKind::Element | ConceptKind::Other => 7.0,
        };
        for &(structure, _) in &case.recorded.whole {
            let places = case.map(structure);
            let place = |at: usize| (places[2 * at], places[2 * at + 1]);
            for &folded in &case.recorded.folded {
                let a = folded as usize;
                for b in (0..case.rows.concepts.len()).filter(|&b| b != a) {
                    let ((ax, ay), (bx, by)) = (place(a), place(b));
                    let clear = (ax - bx).hypot(ay - by) - radius(a) - radius(b);
                    let name = &case.recorded.name;
                    assert!(clear > -0.01, "{name} {structure}: {a} on {b} by {clear}");
                }
            }
        }
    }
}

#[test]
fn a_branch_on_rings_stands_where_it_stood() {
    let mut far = 0.0_f64;
    for case in Case::all(include_bytes!("goldens/radial.json.gz")) {
        for branch in &case.recorded.branches {
            let what = format!("{} {}", case.recorded.name, branch.root);
            let moved = drift(&case.rings(branch), &branch.rings, &what);
            far = far.max(moved);
        }
    }
    assert!(far < TOLERANCE, "{far:e}");
}

#[test]
fn a_dial_stands_where_it_stood() {
    let mut far = 0.0_f64;
    for case in Case::all(include_bytes!("goldens/radial.json.gz")) {
        for branch in &case.recorded.branches {
            let Some(recorded) = &branch.dial else {
                continue;
            };
            let what = format!("{} {}", case.recorded.name, branch.root);
            let moved = compare_dial(&case.dial(branch), recorded, &what);
            far = far.max(moved);
        }
    }
    assert!(far < TOLERANCE, "{far:e}");
}

fn compare_dial(reply: &[u8], recorded: &RecordedDial, what: &str) -> f64 {
    let mut read = Reader::new(reply);
    let read = &mut read;
    let mut made = Vec::new();
    let mut stood = Vec::new();
    let mut pair = |read: &mut Reader<'_>, x: f64, y: f64| {
        made.extend([read.f64().expect("x"), read.f64().expect("y")]);
        stood.extend([x, y]);
    };
    assert_eq!(read.u32(), Ok(recorded.preview_rows), "{what}");
    let [min_x, min_y, max_x, max_y] = recorded.extent;
    pair(read, min_x, min_y);
    pair(read, max_x, max_y);
    let [x, y, radius] = recorded.orphans;
    pair(read, x, y);
    assert!(
        (read.f64().expect("a radius") - radius).abs() < 1e-9,
        "{what}"
    );
    assert_eq!(read.count(1), Ok(recorded.clusters.len()), "{what}");
    for (domain, x, y, rightward, of, corridor, footprint, items) in &recorded.clusters {
        assert_eq!(read.u32(), Ok(*domain), "{what}");
        pair(read, *x, *y);
        assert_eq!(read.flag(), Ok(*rightward == 1), "{what}");
        assert_eq!(read.u32(), Ok(*of), "{what}");
        pair(read, *corridor, *footprint);
        assert_eq!(read.count(1), Ok(items.len()), "{what}");
        for (concept, x, y) in items {
            assert_eq!(read.u32(), Ok(concept.unwrap_or(NONE)), "{what}");
            pair(read, *x, *y);
        }
    }
    let mut stands: HashMap<u32, (f64, f64)> = recorded
        .places
        .iter()
        .map(|&(concept, x, y)| (concept, (x, y)))
        .collect();
    for _ in 0..read.count(20).expect("a count") {
        let concept = read.u32().expect("a place");
        let (x, y) = stands
            .remove(&concept)
            .expect("a concept the record places");
        pair(read, x, y);
    }
    assert!(stands.is_empty(), "{what}: {stands:?}");
    drift(&made, &stood, what)
}
