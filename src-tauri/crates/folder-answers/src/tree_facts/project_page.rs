use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

use folder_views::{
    ConceptGraph, ConceptKind, NameOrder, capabilities_under, degrees, domain_census,
    project_metrics,
};
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::reading::{ReaderLanguage, concept_graph};
use crate::FolderRows;

/// What one project's page counts and lists. Concepts are named by their position in the folder's
/// list of them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct ProjectFacts {
    pub domains: u32,
    pub capabilities: u32,
    pub elements: u32,
    /// Documents in the project, or one relation away from a concept in it.
    pub documents: u32,
    /// Relations the map draws with both ends in the project, the project's own among them.
    pub relations: u32,
    /// The project's domains, the fullest first.
    pub composition: Vec<DomainFacts>,
    /// Domains, capabilities and elements that no project holds, by name: the map draws them, and
    /// no project's counts have them.
    pub unheld: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct DomainFacts {
    pub concept: u32,
    /// Through any number of steps, as everywhere a domain is counted.
    pub capabilities: u32,
    pub elements: u32,
    /// Every capability under the domain, the most connected first.
    pub held: Vec<CapabilityFacts>,
    /// Elements the domain contains directly, the most connected first.
    pub loose: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct CapabilityFacts {
    pub concept: u32,
    /// Every element under it, nested ones included.
    pub elements: u32,
    /// The elements whose nearest capability is this one, so over a domain they add up to its own
    /// count.
    pub own_elements: u32,
    /// Elements it contains directly, the most connected first.
    pub direct: Vec<u32>,
}

/// Elements nested deeper than this contain each other in a circle, which leads to no capability.
const ELEMENT_DEPTH_MAX: usize = 64;

/// O(concepts + relations), and what the project's domains list.
pub(super) fn project_page(
    folder: &FolderRows,
    language: ReaderLanguage,
    project: &str,
) -> ProjectFacts {
    let graph = concept_graph(folder, language);
    let metrics = project_metrics(&graph, project);
    ProjectFacts {
        domains: metrics.domains,
        capabilities: metrics.capabilities,
        elements: metrics.elements,
        documents: metrics.documents,
        relations: metrics.relations + own_relations(folder, project),
        composition: composition(folder, language, &graph, project),
        unheld: held_by_no_project(folder, language),
    }
}

/// O(concepts), and the order of the ones found.
fn held_by_no_project(folder: &FolderRows, language: ReaderLanguage) -> Vec<u32> {
    let counted = |kind: &str| {
        let kind = ConceptKind::of(kind);
        matches!(
            kind,
            ConceptKind::Domain | ConceptKind::Capability | ConceptKind::Element
        )
    };
    let mut found: Vec<(u32, &str)> = (0..)
        .zip(folder.concepts())
        .filter(|(_, row)| row.project_ids.is_empty() && counted(&row.kind))
        .map(|(at, row)| (at, language.concept_name(row)))
        .collect();
    let names = language.names();
    found.sort_by(|(_, left), (_, right)| names.compare(left, right));
    found.into_iter().map(|(at, _)| at).collect()
}

/// The relations between the project itself and what is in it. O(concepts + relations).
fn own_relations(folder: &FolderRows, project: &str) -> u32 {
    let own = format!("project:{project}");
    let inside: HashSet<&str> = folder
        .concepts()
        .iter()
        .filter(|row| {
            ConceptKind::of(&row.kind).is_on_map()
                && row.project_ids.iter().any(|id| **id == *project)
        })
        .map(|row| &*row.id)
        .collect();
    let mut count = 0;
    for relation in folder.relations() {
        let (from, to) = (&*relation.from, &*relation.to);
        let joins = (from == own && inside.contains(to)) || (to == own && inside.contains(from));
        count += u32::from(joins);
    }
    count
}

fn composition(
    folder: &FolderRows,
    language: ReaderLanguage,
    graph: &ConceptGraph,
    project: &str,
) -> Vec<DomainFacts> {
    let concepts = folder.concepts();
    let belongs = |concept: u32| {
        let row = concepts.get(concept as usize);
        row.is_some_and(|row| row.project_ids.iter().any(|id| **id == *project))
    };
    let names = language.names();
    let mut domains = domain_census(graph, names, &[ConceptKind::Domain]);
    domains.retain(|row| belongs(row.concept));
    if domains.is_empty() {
        return Vec::new();
    }

    let kinds: Vec<ConceptKind> = concepts
        .iter()
        .map(|row| ConceptKind::of(&row.kind))
        .collect();
    let containers = graph.containers();
    let degrees = degrees(graph);
    let shown = |concept: u32| {
        let row = concepts.get(concept as usize);
        row.map_or("", |row| language.concept_name(row))
    };
    let by_weight = |list: &mut Vec<u32>| most_connected_first(list, &degrees, names, shown);
    let counted = domain_census(graph, names, &[ConceptKind::Capability]);
    let under: HashMap<u32, u32> = counted
        .iter()
        .map(|row| (row.concept, row.elements))
        .collect();
    let own = own_elements(&kinds, &containers);
    let mut direct: HashMap<u32, Vec<u32>> = HashMap::new();
    for (element, container) in elements(&kinds, &containers) {
        direct.entry(container).or_default().push(element);
    }
    direct.values_mut().for_each(by_weight);

    domains
        .into_iter()
        .map(|row| {
            let mut held = capabilities_under(graph, row.concept);
            by_weight(&mut held);
            let listed = |concept: u32| direct.get(&concept).cloned().unwrap_or_default();
            DomainFacts {
                concept: row.concept,
                capabilities: row.capabilities,
                elements: row.elements,
                loose: listed(row.concept),
                held: held
                    .into_iter()
                    .map(|concept| CapabilityFacts {
                        concept,
                        elements: under.get(&concept).copied().unwrap_or_default(),
                        own_elements: own.get(&concept).copied().unwrap_or_default(),
                        direct: listed(concept),
                    })
                    .collect(),
            }
        })
        .collect()
}

/// Concepts of the same weight by the name a row shows, then as they came.
fn most_connected_first<'a>(
    list: &mut [u32],
    degrees: &[u32],
    names: NameOrder,
    shown: impl Fn(u32) -> &'a str,
) {
    let degree = |concept: u32| degrees.get(concept as usize).copied().unwrap_or_default();
    list.sort_by(|&left, &right| {
        Reverse(degree(left))
            .cmp(&Reverse(degree(right)))
            .then_with(|| names.compare(shown(left), shown(right)))
    });
}

/// Every element that something contains, with what contains it.
fn elements(kinds: &[ConceptKind], containers: &[Option<u32>]) -> impl Iterator<Item = (u32, u32)> {
    kinds
        .iter()
        .zip(containers)
        .zip(0..)
        .filter(|&((&kind, _), _)| kind == ConceptKind::Element)
        .filter_map(|((_, &container), element)| Some((element, container?)))
}

/// Per capability, the elements with no nearer one. An element under an element counts with it.
fn own_elements(kinds: &[ConceptKind], containers: &[Option<u32>]) -> HashMap<u32, u32> {
    let mut own = HashMap::new();
    for (_, container) in elements(kinds, containers) {
        let mut above = Some(container);
        for _ in 0..ELEMENT_DEPTH_MAX {
            let Some(at) = above else { break };
            match kinds.get(at as usize) {
                Some(ConceptKind::Capability) => {
                    *own.entry(at).or_default() += 1;
                    break;
                }
                Some(ConceptKind::Element) => {
                    above = containers.get(at as usize).copied().flatten();
                }
                _ => break,
            }
        }
    }
    own
}
