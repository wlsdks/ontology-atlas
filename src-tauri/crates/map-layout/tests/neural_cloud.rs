//! Neural's cloud against the places the TypeScript layout gave before it was deleted, and what
//! holds for every cloud. The TypeScript is in Git history at `089003db14`, under
//! `src/widgets/ontology-map/model/dome-view`. The places of `one-domain`, `two-projects` and
//! `wide-capability` are this layout's own: there one domain holds half the cloud or more, and the
//! TypeScript started its members on or near one point.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a missing golden or a bad index should fail the test loudly"
)]

use map_layout::concept_graph::ConceptKind;
use map_layout::neural::{Cloud, CloudGraph, Link, LinkKind, Point3, lay_out_cloud};
use serde::Deserialize;

/// The distance from the spin centre to the farthest concept of a settled cloud.
const FIT_RADIUS: f64 = 224.0;
/// How far a place may stand from the golden's.
const TOLERANCE: f64 = FIT_RADIUS * 1e-6;

#[derive(Deserialize)]
struct Golden {
    /// Id and kind.
    nodes: Vec<(String, String)>,
    /// Two places in `nodes` and the relation between them.
    edges: Vec<(usize, usize, String)>,
    /// x, y and z of each node in turn.
    places: Vec<f64>,
    /// Each node's domain, or -1.
    clusters: Vec<i64>,
    dependencies: Vec<u32>,
    domains: Vec<usize>,
}

impl Golden {
    fn graph(&self) -> CloudGraph<'_> {
        let kind = |kind: &str| match kind {
            "project" => ConceptKind::Project,
            "domain" => ConceptKind::Domain,
            "capability" => ConceptKind::Capability,
            "element" => ConceptKind::Element,
            other => panic!("{other} is no kind"),
        };
        let concepts = self.nodes.iter().map(|(id, k)| (id.as_str(), kind(k)));
        // The clouds were recorded under a concept's first domain, else its last capability; the folder
        // now says which container holds it, and the others' relations pull like any other.
        let holds = |to: usize| {
            let holders = |domain: bool| {
                self.edges.iter().filter(move |(from, held, relation)| {
                    *held == to
                        && matches!(relation.as_str(), "contains" | "belongs_to")
                        && (self.nodes[*from].1 == "domain") == domain
                })
            };
            let holder = holders(true).next().or_else(|| holders(false).next_back());
            holder.map(|edge| edge.0)
        };
        let links = self.edges.iter().map(|(from, to, relation)| Link {
            from: *from,
            to: *to,
            kind: match relation.as_str() {
                "contains" | "belongs_to" if holds(*to) == Some(*from) => LinkKind::Contains,
                "depends_on" => LinkKind::DependsOn,
                _ => LinkKind::Other,
            },
        });
        CloudGraph::new(concepts.collect(), links)
    }
}

fn laid_out(graph: &CloudGraph<'_>) -> Cloud {
    lay_out_cloud(graph, 3, &|| false).unwrap()
}

macro_rules! goldens {
    ($($test:ident: $name:literal,)*) => {
        $(#[test]
        fn $test() {
            let golden: Golden =
                serde_json::from_str(include_str!(concat!("goldens/neural/", $name, ".json"))).unwrap();
            follows(&golden, $name);
        })*
    };
}

fn follows(golden: &Golden, name: &str) {
    let cloud = laid_out(&golden.graph());
    assert_eq!(cloud.places.len(), golden.nodes.len(), "{name}");
    for (at, (place, wanted)) in cloud.places.iter().zip(golden.places.chunks(3)).enumerate() {
        for axis in 0..3 {
            let off = (place[axis] - wanted[axis]).abs();
            assert!(off <= TOLERANCE, "{name}: concept {at} stands {off} off");
        }
    }
    let clusters: Vec<i64> = cloud
        .clusters
        .iter()
        .map(|domain| domain.map_or(-1, |at| i64::try_from(at).unwrap()))
        .collect();
    assert_eq!(clusters, golden.clusters, "{name}");
    assert_eq!(cloud.dependencies, golden.dependencies, "{name}");
    assert_eq!(cloud.domains, golden.domains, "{name}");
}

goldens! {
    an_empty_folder: "empty",
    one_concept: "one-concept",
    a_folder_without_relations: "no-relations",
    two_projects: "two-projects",
    a_folder_without_a_domain: "no-domain",
    one_domain: "one-domain",
    two_domains: "two-domains",
    second_parents_a_containment_loop_and_a_deep_chain: "loose-ends",
    ids_that_order_by_utf16: "non-ascii",
    four_domains: "domains-4",
    nine_domains: "domains-9",
    thirty_four_domains: "domains-34",
    a_hundred_and_twenty_domains: "domains-120",
    every_pair_measured: "synth-160",
    far_concepts_measured_together: "synth-600",
    a_coupling_group_past_the_exact_ceiling: "wide-capability",
}

/// A project, its domains, 15 % capabilities dealt among them and the rest elements, with one
/// dependency in four elements.
struct Folder {
    ids: Vec<String>,
    links: Vec<Link>,
    domains: usize,
    capabilities: usize,
}

impl Folder {
    fn of(size: usize, domains: usize) -> Self {
        let capabilities = (size * 3).div_ceil(20).max(domains);
        let capability = |c: usize| 1 + domains + c % capabilities;
        let holds = |from, to| Link {
            from,
            to,
            kind: LinkKind::Contains,
        };
        let mut links: Vec<Link> = (0..domains).map(|d| holds(0, 1 + d)).collect();
        links.extend((0..capabilities).map(|c| holds(1 + c % domains, capability(c))));
        for at in 1 + domains + capabilities..size {
            links.push(holds(capability(at * 7919), at));
            if at % 4 == 0 {
                links.push(Link {
                    from: at,
                    to: capability(at * 31),
                    kind: LinkKind::DependsOn,
                });
            }
        }
        Self {
            ids: (0..size).map(|at| format!("concept-{at:05}")).collect(),
            links,
            domains,
            capabilities,
        }
    }

    fn graph(&self) -> CloudGraph<'_> {
        let kind = |at: usize| match at.checked_sub(1) {
            None => ConceptKind::Project,
            Some(k) if k < self.domains => ConceptKind::Domain,
            Some(k) if k < self.domains + self.capabilities => ConceptKind::Capability,
            Some(_) => ConceptKind::Element,
        };
        let concepts = self.ids.iter().enumerate();
        let concepts = concepts.map(|(at, id)| (id.as_str(), kind(at))).collect();
        CloudGraph::new(concepts, self.links.iter().copied())
    }
}

fn distance(a: Point3, b: Point3) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1]).hypot(a[2] - b[2])
}

#[test]
fn the_cloud_does_not_depend_on_the_number_of_threads() {
    for size in [120, 1_500] {
        let folder = Folder::of(size, 9);
        let alone = lay_out_cloud(&folder.graph(), 1, &|| false).unwrap();
        for threads in [2, 6] {
            let shared = lay_out_cloud(&folder.graph(), threads, &|| false).unwrap();
            assert_eq!(shared, alone, "{size} concepts on {threads} threads");
        }
    }
}

#[test]
fn clusters_stand_apart_and_hold_their_members() {
    for domains in [2, 4, 11, 20] {
        let folder = Folder::of(domains * 18, domains);
        let cloud = laid_out(&folder.graph());
        let reach = |domain: usize| {
            let members = cloud.places.iter().zip(&cloud.clusters);
            members
                .filter(|(_, held)| **held == Some(domain))
                .map(|(place, _)| distance(*place, cloud.places[domain]))
                .fold(0.0, f64::max)
        };
        for &a in &cloud.domains {
            for &b in cloud.domains.iter().filter(|&&b| b > a) {
                let between = distance(cloud.places[a], cloud.places[b]);
                assert!(
                    between > reach(a) + reach(b),
                    "{domains} domains: {a} and {b}"
                );
            }
            let project = distance(cloud.places[0], cloud.places[a]);
            assert!(project > reach(a), "the project stands in {a}");
        }
    }
}

#[test]
fn a_settled_cloud_fills_the_fit_radius_and_turns_about_its_middle() {
    let cloud = laid_out(&Folder::of(700, 12).graph());
    let farthest = cloud.places.iter().map(|&p| distance(p, [0.0; 3]));
    assert!((farthest.fold(0.0, f64::max) - FIT_RADIUS).abs() < 1e-9);
    let sum = |axis: usize| {
        cloud
            .domains
            .iter()
            .map(|&d| cloud.places[d][axis])
            .sum::<f64>()
    };
    let count = f64::from(u32::try_from(cloud.domains.len()).unwrap());
    assert!((sum(0) / count).hypot(sum(2) / count) < FIT_RADIUS * 0.1);
}

#[test]
fn a_concept_that_holds_itself_or_names_no_concept_is_laid_out_without_that_relation() {
    let folder = Folder::of(40, 3);
    let mut odd = Folder::of(40, 3);
    for (from, to) in [(5, 5), (5, 40), (99, 5)] {
        let kind = LinkKind::Contains;
        odd.links.insert(0, Link { from, to, kind });
    }
    assert_eq!(laid_out(&odd.graph()), laid_out(&folder.graph()));
}

#[test]
fn a_folder_nested_as_deep_as_it_has_notes_is_laid_out() {
    let count = 5_000;
    let ids: Vec<String> = (0..count).map(|at| format!("concept-{at:05}")).collect();
    let kind = |at| {
        if at == 0 {
            ConceptKind::Domain
        } else {
            ConceptKind::Capability
        }
    };
    let concepts = ids
        .iter()
        .enumerate()
        .map(|(at, id)| (id.as_str(), kind(at)));
    let chain = (1..count).map(|to| Link {
        from: to - 1,
        to,
        kind: LinkKind::Contains,
    });
    let cloud = laid_out(&CloudGraph::new(concepts.collect(), chain));
    assert!(cloud.places.iter().flatten().all(|at| at.is_finite()));
}

#[test]
fn a_stopped_layout_gives_no_cloud() {
    use std::sync::atomic::{AtomicUsize, Ordering};

    for size in [120, 900] {
        let folder = Folder::of(size, 4);
        let asked = AtomicUsize::new(0);
        let stopped = || asked.fetch_add(1, Ordering::Relaxed) >= 5;
        assert_eq!(lay_out_cloud(&folder.graph(), 2, &stopped), None);
        assert_eq!(asked.load(Ordering::Relaxed), 6, "it is not asked again");
    }
}
