//! One map request and its reply: the graph it asks about, then what its view needs. The app
//! command, the layout program and every test answer through [`answer`], so they cannot disagree,
//! and [`MapGraph::model`] alone makes the model, whichever way the graph came.
//!
//! The TypeScript side is `src/shared/lib/open-vault/view-layout/`, and
//! `tests/fixtures/map-wire-cases.json` holds cases both sides must read and write byte for
//! byte. Numbers, flags and optional values are written as `map_layout::wire` states; a string is a
//! `u32` byte length and UTF-8.
//!
//! Request: `u8` view ([`View`]); `u32` number (bytes 1 to 4); `u8` where the graph is.
//!
//! * 0, the folder Rust holds: `u32` open, `u32` revision, the reader's language as a string, and
//!   `u32` count of the concepts the WebView draws, refused when Rust draws another number.
//! * 1, the request itself, for a folder still being read: `u32` concept count, each its id and
//!   name as strings and `u8` kind (0 project, 1 domain, 2 capability, 3 element); `u32` relation
//!   count, each two places and `u8` type (0 contains, 1 depends on, 2 describes, 3 related to,
//!   4 is a, 5 contains what another concept holds).
//!
//! Then an optional list of the places the model is made of, every concept when absent; then, for
//! a layout, `u32` count and the ids the view's part names beside the concepts. A place is a `u32`:
//! first the concepts the map draws, in the folder's order, then those ids. The Flat and the hex
//! view end with their own part (`map_layout::wire`), the model with nothing.
//!
//! The model's reply, after the shared head: an optional project; `u32` domain count, each a place,
//! `u32` capabilities and elements it holds through any number of steps, domains that depend on it
//! and lines it draws, its capabilities and its elements outside any as lists; `u32` capability
//! count, each a place, its domain, `u32` relations to and from other domains, and its elements;
//! `u32` flow count, each two domains and `u32`
//! relations there and back; `u32` count of capability dependencies, each two places; the pairs
//! `related_to` joins in the same shape; the loose concepts; `u32` relation count, each two places
//! and `u8` reading (0 depends, 1 broader, 2 relates); the domains' order; `u32`
//! count of the projects of a folder that holds several, each a place, the domains it holds and the
//! domains it lists and another holds as lists; and a flag, 1 when the first of them leads the map.
//! A list is a `u32` count and places.

mod branch;
mod model;
mod neural;
mod request;

use std::collections::{HashMap, HashSet};
use std::time::Instant;

use map_layout::concept_graph::{self, ConceptGraph};
use map_layout::wire::{
    FlatRequest, FlatSettings, View, WireError, answer_flat, answer_hex, read_hex_settings,
    read_settings,
};
use map_layout::{
    Capability, CapabilityDependency, DialModel, Domain, DomainFlow, Ground, Stopped,
};

pub use request::{GraphSource, HeldGraph, graph_source};
pub use request::{write_carried, write_held};

use crate::graph::{ConceptKind, MapGraph, RelationType};
use crate::model::MapModel;
use crate::rows::MapRows;
use request::Asked;

/// The reply to one request. `held` are the rows of the folder [`graph_source`] names, read at its
/// revision; a request that carries its graph takes none. `stopped` is asked between units of work
/// of a layout.
pub fn answer(
    body: &[u8],
    held: Option<MapRows>,
    threads: usize,
    stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    let started = Instant::now();
    let mut asked = Asked::read(body, held)?;
    match asked.view {
        View::Flat => answer_flat(&flat_request(asked)?, threads, stopped),
        View::Hex => {
            let settings = read_hex_settings(&mut asked.read, &asked.ids)?;
            let held = MapGraph::new(asked.rows.concepts.clone(), asked.rows.relations.clone());
            let model = held.model();
            let graph = board_graph(&asked.rows, &asked.ids, &model);
            answer_hex(asked.number, &graph, &settings, &asked.ids, stopped)
        }
        View::Neural => neural::answer(&asked, threads, started, stopped),
        View::Branch => branch::answer(asked, started, stopped),
        View::Model => {
            asked.read.end()?;
            let graph = MapGraph::new(asked.rows.concepts, asked.rows.relations);
            let places = MapRows::places(&asked.ids);
            Ok(model::encode(
                asked.number,
                &graph.model(),
                &places,
                started,
            ))
        }
    }
}

/// The reply a failed Flat layout gets, on demand.
pub fn seeded_answer(body: &[u8], held: Option<MapRows>) -> Result<Vec<u8>, WireError> {
    map_layout::wire::seeded_answer(&flat_request(Asked::read(body, held)?)?)
}

fn flat_request(mut asked: Asked<'_>) -> Result<FlatRequest, WireError> {
    let settings: FlatSettings = read_settings(&mut asked.read, &asked.ids)?;
    let graph = MapGraph::new(asked.rows.concepts, asked.rows.relations);
    let model = graph.model();
    Ok(FlatRequest {
        number: asked.number,
        order: owned(&model.order),
        model: dial_model(&model),
        settings,
        ids: asked.ids,
    })
}

fn owned(ids: &[&str]) -> Vec<String> {
    ids.iter().map(|&id| id.to_string()).collect()
}

/// The containment the Flat layout places, from the model the WebView draws.
fn dial_model(model: &MapModel<'_>) -> DialModel {
    let domain_of: HashMap<&str, &str> = model
        .capabilities
        .iter()
        .map(|c| (c.id, c.domain))
        .collect();
    let domain = |capability: &str| {
        let of = domain_of.get(capability).copied();
        of.unwrap_or_default().to_string()
    };
    let held: HashSet<&str> = (model.grounds.iter())
        .flat_map(|ground| ground.domains.iter().copied())
        .collect();
    let in_none: Vec<&str> = (model.order.iter().copied())
        .filter(|domain| !held.contains(domain))
        .collect();
    let in_none = (!model.grounds.is_empty() && !in_none.is_empty()).then(|| Ground {
        project_id: None,
        domain_ids: owned(&in_none),
    });
    let grounds = (model.grounds.iter()).map(|ground| Ground {
        project_id: Some(ground.project.to_string()),
        domain_ids: owned(&ground.domains),
    });
    DialModel {
        grounds: grounds.chain(in_none).collect(),
        first_leads: model.first_leads,
        project_id: model.project.map(|project| project.id.to_string()),
        domains: model
            .domains
            .iter()
            .map(|d| Domain {
                id: d.id.to_string(),
                capability_ids: owned(&d.capabilities),
                direct_element_ids: owned(&d.elements),
            })
            .collect(),
        capabilities: model
            .capabilities
            .iter()
            .map(|c| Capability {
                id: c.id.to_string(),
                element_ids: owned(&c.elements),
            })
            .collect(),
        flows: model
            .flows
            .iter()
            .map(|flow| DomainFlow {
                a: flow.a.to_string(),
                b: flow.b.to_string(),
                total: f64::from(flow.ab + flow.ba),
            })
            .collect(),
        capability_dependencies: model
            .dependencies
            .iter()
            .map(|dependency| CapabilityDependency {
                from: dependency.from.to_string(),
                to: dependency.to.to_string(),
                from_domain: domain(dependency.from),
                to_domain: domain(dependency.to),
            })
            .collect(),
        orphan_ids: owned(&model.loose),
    }
}

/// The graph the hex board reads: each concept in the domain or capability the model puts it in,
/// and the dependencies the folder states. It names a concept by its place in `ids`.
fn board_graph<'a>(rows: &'a MapRows, ids: &[String], model: &MapModel<'a>) -> ConceptGraph<'a> {
    let places = MapRows::places(ids);
    let kind = |kind| match kind {
        ConceptKind::Project => Some(concept_graph::ConceptKind::Project),
        ConceptKind::Domain => Some(concept_graph::ConceptKind::Domain),
        ConceptKind::Capability => Some(concept_graph::ConceptKind::Capability),
        ConceptKind::Element => Some(concept_graph::ConceptKind::Element),
        ConceptKind::Other => None,
    };
    let concepts = rows
        .concepts
        .iter()
        .filter_map(|c| Some((&*c.id, kind(c.kind)?, *places.get(&*c.id)?)));
    let inside = |holder: &'a str, held: &[&'a str]| {
        let contains = |&held| (holder, held, concept_graph::Relation::Contains);
        held.iter().map(contains).collect::<Vec<_>>()
    };
    let of_domains = model.domains.iter().flat_map(|domain| {
        let around = domain.around.map(|outer| inside(outer, &[domain.id]));
        let capabilities = inside(domain.id, &domain.capabilities);
        let elements = inside(domain.id, &domain.elements);
        around
            .into_iter()
            .flatten()
            .chain(capabilities)
            .chain(elements)
    });
    let of_capabilities = (model.capabilities.iter())
        .flat_map(|capability| inside(capability.id, &capability.elements));
    let dependencies = rows
        .relations
        .iter()
        .filter(|relation| relation.relation_type == RelationType::DependsOn)
        .map(|relation| {
            (
                &*relation.from,
                &*relation.to,
                concept_graph::Relation::DependsOn,
            )
        });
    ConceptGraph::placed(
        concepts,
        of_domains.chain(of_capabilities).chain(dependencies),
    )
}
