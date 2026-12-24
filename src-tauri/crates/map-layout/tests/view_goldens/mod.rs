//! Reads the hex board's goldens. The TypeScript that gave these answers and their
//! writer, `src-tauri/crates/map-layout/tools/write-view-goldens.mjs`, are in Git history at
//! `7c416018c6`. `loose-ends` holds two projects, and its board was recorded again when a board
//! of several projects stopped drawing one of them.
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
    pub boards: Vec<BoardCase>,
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
        Self {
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
        let mut contains = Vec::new();
        let mut depends_on = Vec::new();
        for (from, to, relation) in &self.edges {
            let (from, to) = (&self.nodes[*from], &self.nodes[*to]);
            match relation.as_str() {
                "contains" => contains.push((from, to)),
                "belongs_to" => contains.push((to, from)),
                "depends_on" => depends_on.push((&*from.0, &*to.0, Relation::DependsOn)),
                other => panic!("{other} is no relation"),
            }
        }
        // The board was recorded under the first holder by id, a capability's before a domain's;
        // the folder now says which one holds a concept.
        contains.sort_by_key(|((id, kind), _)| (kind != "capability", id));
        let edges = contains
            .into_iter()
            .map(|(holder, held)| (&*holder.0, &*held.0, Relation::Contains))
            .chain(depends_on);
        ConceptGraph::new(kinds, edges)
    }
}

macro_rules! cases {
    ($($name:literal),* $(,)?) => {
        pub const CASES: &[&str] = &[$($name),*];

        pub fn read_case(name: &str) -> Case {
            match name {
                $($name => {
                    let mut case: Case = serde_json::from_str(include_str!(concat!("../goldens/views/", $name, ".json"))).unwrap();
                    case.name = $name;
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
