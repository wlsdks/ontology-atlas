//! Neural's cloud: every concept a point in space, one cluster per domain, laid out from the graph.
//!
//! Height and bearing start from containment (`start.rs`), each cluster is given a place of its own
//! (`volume.rs`), and relations then pull the points into shape while they keep apart (`relax.rs`).
//! There is no randomness and the iteration count is fixed by the number of concepts, so one graph
//! always gives one cloud, and switching arrangement keeps a reader's sense of place.

mod grid;
mod groups;
mod octree;
mod parents;
mod relax;
mod start;
mod volume;

use crate::concept_graph::ConceptKind;
use crate::stop::{Stop, Stopped};

/// A point in cloud units, y up. The spin axis is x = z = 0.
pub type Point3 = [f64; 3];

/// Places in the list of concepts that hold no more than `u32::MAX` of them.
pub(crate) type At = usize;

/// The camera the cloud is arranged for: the page draws it with these
/// (`dome-view/camera/orbit.ts` and `projection.ts`), and `neural-cloud.test.ts` there draws a
/// cloud with the page's own values, so the two cannot drift apart.
const REST_YAW: f64 = 0.55;
const REST_PITCH: f64 = 0.85;
const FOCAL: f64 = 1200.0;
/// The distance from the spin centre to the farthest concept of a settled cloud.
const FIT_RADIUS: f64 = 224.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LinkKind {
    /// The first concept holds the second.
    Contains,
    /// The first concept depends on the second.
    DependsOn,
    /// Any other relation: it pulls like the rest and is never drawn as a dependency.
    Other,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Link {
    pub from: usize,
    pub to: usize,
    pub kind: LinkKind,
}

/// The concepts the map draws, in the order a reply names them, and every relation between two of
/// them. A relation is counted as often as it is stated.
#[derive(Clone, Debug, Default)]
pub struct CloudGraph<'a> {
    concepts: Vec<(&'a str, ConceptKind)>,
    links: Vec<Link>,
}

impl<'a> CloudGraph<'a> {
    /// A link from a concept to itself, or to a place past the concepts, is dropped. O(V + E).
    pub fn new(
        concepts: Vec<(&'a str, ConceptKind)>,
        links: impl IntoIterator<Item = Link>,
    ) -> Self {
        let count = concepts.len();
        let drawn = |link: &Link| link.from != link.to && link.from < count && link.to < count;
        let links = links.into_iter().filter(drawn).collect();
        CloudGraph { concepts, links }
    }

    pub fn domains(&self) -> usize {
        let domain = |(_, kind): &&(&str, ConceptKind)| *kind == ConceptKind::Domain;
        self.concepts.iter().filter(domain).count()
    }
}

/// Everything Neural draws of a graph, each list in the graph's order.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Cloud {
    pub places: Vec<Point3>,
    /// The domain whose cluster holds each concept; a domain holds itself.
    pub clusters: Vec<Option<usize>>,
    /// The dependencies each concept has, in either direction.
    pub dependencies: Vec<u32>,
    /// The domains, in id order.
    pub domains: Vec<usize>,
}

/// The cloud of `graph` on up to `threads` threads; its places do not depend on how many. `None`
/// when `stopped` answered yes. Each iteration is O(V²) up to 400 concepts and O(V log V) above.
#[allow(
    clippy::indexing_slicing,
    reason = "`CloudGraph::new` keeps every link inside the concepts"
)]
pub fn lay_out_cloud(
    graph: &CloudGraph<'_>,
    threads: usize,
    stopped: Stopped<'_>,
) -> Option<Cloud> {
    let stop = Stop::new(stopped);
    if stop.now() {
        return None;
    }
    let CloudGraph { concepts, links } = graph;
    let parents = parents::drawn_parents(concepts, links);
    let clusters = parents::cluster_domains(concepts, &parents);
    let mut dependencies = vec![0_u32; concepts.len()];
    for link in links.iter().filter(|l| l.kind == LinkKind::DependsOn) {
        dependencies[link.from] += 1;
        dependencies[link.to] += 1;
    }
    let domains = start::in_id_order(concepts, ConceptKind::Domain);
    let mut places = start::starting_places(concepts, &parents);
    if !links.is_empty() && concepts.len() >= 2 {
        places = relax::relax(
            &relax::Given {
                concepts,
                links,
                clusters: &clusters,
                domains: &domains,
            },
            places,
            threads,
            &stop,
        )?;
    }
    Some(Cloud {
        places,
        clusters,
        dependencies,
        domains,
    })
}

/// The length of a vector as ECMAScript engines compute `Math.hypot`: scaled by its largest side
/// and summed with Kahan compensation, as [`crate::seed::hypot`] does for two values.
fn length([x, y, z]: Point3) -> f64 {
    let max = x.abs().max(y.abs()).max(z.abs());
    if max == 0.0 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    let mut compensation = 0.0_f64;
    for value in [x, y, z] {
        let scaled = value.abs() / max;
        let summand = scaled * scaled - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    libm::sqrt(sum) * max
}
