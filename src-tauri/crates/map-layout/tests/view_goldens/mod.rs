//! Reads the hex board's and the tree's goldens. The TypeScript that gave these answers and their
//! writer, `src-tauri/crates/map-layout/tools/write-view-goldens.mjs`, are in Git history at
//! `7c416018c6`.
#![allow(dead_code, reason = "each test file reads the part it compares")]

use map_layout::concept_graph::{ConceptGraph, ConceptKind, Relation};
use map_layout::hex::{BoardRecord, Cell};
use serde::Deserialize;

#[derive(Deserialize)]
pub struct Case {
    #[serde(skip)]
    pub name: &'static str,
    nodes: Vec<(String, String)>,
    edges: Vec<(usize, usize, String)>,
    pub tree: TreeSphere,
    pub boards: Vec<BoardCase>,
    #[serde(skip)]
    pub tree_i32: Vec<i32>,
    #[serde(skip)]
    pub tree_f32: Vec<f32>,
}

#[derive(Deserialize)]
pub struct TreeSphere {
    pub centre: [f64; 3],
    pub radius: f64,
}

#[derive(Deserialize)]
pub struct BoardCase {
    pub aspect: f64,
    pub prior: Option<Record>,
    pub expected: ExpectedBoard,
}

#[derive(Deserialize, Debug, PartialEq)]
pub struct Record {
    pub reg: u32,
    pub seeds: Vec<(String, i32, i32)>,
    pub cells: Vec<(String, i32, i32)>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpectedBoard {
    pub tiles: Vec<ExpectedTile>,
    pub regions: Vec<ExpectedRegion>,
    pub dependencies: Vec<(usize, usize)>,
    pub canals: Vec<ExpectedCanal>,
    /// Least x, greatest x, least y, greatest y.
    pub bounds: [f64; 4],
    pub reg: u32,
    pub reflowed: bool,
    pub record: Record,
    pub lattice: Option<ExpectedLattice>,
}

#[derive(Deserialize, Debug, PartialEq)]
pub struct ExpectedTile {
    pub node: u32,
    pub kind: String,
    pub q: i32,
    pub r: i32,
    pub x: f64,
    pub y: f64,
    pub ring: u32,
    pub bucket: u8,
    pub domain: Option<usize>,
    pub elements: Vec<u32>,
}

#[derive(Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExpectedRegion {
    pub domain: usize,
    pub capabilities: Vec<usize>,
    pub element_count: u32,
}

#[derive(Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExpectedCanal {
    pub from: usize,
    pub to: usize,
    pub count: u32,
    pub two_way: bool,
}

#[derive(Deserialize, Debug, PartialEq)]
pub struct ExpectedLattice {
    pub nodes: usize,
    pub edges: usize,
    pub digest: String,
}

impl Record {
    pub fn of(record: &BoardRecord<'_>) -> Self {
        let sorted = |places: &[(&str, Cell)]| {
            let mut list: Vec<_> = places
                .iter()
                .map(|(id, c)| ((*id).to_string(), c.q, c.r))
                .collect();
            list.sort_by(|a, b| a.0.encode_utf16().cmp(b.0.encode_utf16()));
            list
        };
        Record {
            reg: record.reg,
            seeds: sorted(&record.seeds),
            cells: sorted(&record.cells),
        }
    }

    pub fn as_kept(&self) -> BoardRecord<'_> {
        fn places(list: &[(String, i32, i32)]) -> Vec<(&str, Cell)> {
            list.iter()
                .map(|(id, q, r)| (id.as_str(), Cell::new(*q, *r)))
                .collect()
        }
        BoardRecord {
            reg: self.reg,
            seeds: places(&self.seeds),
            cells: places(&self.cells),
        }
    }
}

impl Case {
    pub fn graph(&self) -> ConceptGraph<'_> {
        let kinds = self.nodes.iter().map(|(id, kind)| {
            let kind = match kind.as_str() {
                "project" => ConceptKind::Project,
                "domain" => ConceptKind::Domain,
                "capability" => ConceptKind::Capability,
                "element" => ConceptKind::Element,
                other => panic!("{other} is no kind"),
            };
            (id.as_str(), kind)
        });
        let edges = self.edges.iter().map(|(from, to, relation)| {
            let relation = match relation.as_str() {
                "contains" => Relation::Contains,
                "belongs_to" => Relation::BelongsTo,
                "depends_on" => Relation::DependsOn,
                other => panic!("{other} is no relation"),
            };
            (
                self.nodes[*from].0.as_str(),
                self.nodes[*to].0.as_str(),
                relation,
            )
        });
        ConceptGraph::new(kinds, edges)
    }
}

fn words<const N: usize, T>(bytes: &[u8], read: fn([u8; N]) -> T) -> Vec<T> {
    let (words, rest) = bytes.as_chunks::<N>();
    assert!(rest.is_empty());
    words.iter().map(|&word| read(word)).collect()
}

macro_rules! cases {
    ($($name:literal),* $(,)?) => {
        pub const CASES: &[&str] = &[$($name),*];

        pub fn read_case(name: &str) -> Case {
            match name {
                $($name => {
                    let mut case: Case = serde_json::from_str(include_str!(concat!("../goldens/views/", $name, ".json"))).unwrap();
                    case.name = $name;
                    case.tree_i32 = words(include_bytes!(concat!("../goldens/views/", $name, ".tree.i32")), i32::from_le_bytes);
                    case.tree_f32 = words(include_bytes!(concat!("../goldens/views/", $name, ".tree.f32")), f32::from_le_bytes);
                    case
                })*
                other => panic!("no golden named {other}"),
            }
        }
    };
}

cases![
    "repo-vault",
    "storefront",
    "starter-ko",
    "synth-2000",
    "empty",
    "project-alone",
    "domain-alone",
    "elements-alone",
    "non-ascii",
    "loose-ends",
    "no-project",
    "one-head",
    "ring",
    "overflow",
    "spiral",
    "many-domains",
    "wide-domain",
];
