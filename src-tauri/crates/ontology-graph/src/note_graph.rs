//! The graph the app judges the health of: read off the notes a window holds, without the identity
//! check that refuses a folder whose nodes have no `uid:` yet.
//!
//! It names nodes by the app's own rule, which is narrower than the compiler's: a name is a slug,
//! a slug's last part or the `slug:` a note declares, and one that two notes share reaches neither.

use std::collections::HashMap;

use answer_format::collation::sort_key;
use answer_format::whitespace::trim;
use rayon::iter::{IndexedParallelIterator, IntoParallelRefIterator, ParallelIterator};
use rayon::slice::ParallelSliceMut;
use vault_document::frontmatter::Frontmatter;
use vault_document::{VaultNote, neighbor_refs};

use crate::adjacency::Adjacency;
use crate::compiled_graph::{EdgeId, NodeId};
use crate::graph_compiler::is_path_like;
use crate::query::graph_shape::{GraphShape, Link};

/// What [`VaultNote::issues`] names a line no reader could use.
const UNREADABLE_LINE: &str = "malformed-frontmatter-line";

struct NoteNode<'a> {
    slug: &'a str,
    kind: &'a str,
    frontmatter: &'a Frontmatter,
    unreadable_lines: usize,
    domain: Option<NodeId>,
}

/// What one name reaches.
struct Named {
    /// The node whose whole slug the name is.
    slug: Option<NodeId>,
    /// The one node the name reaches; none once two answer to it.
    only: Option<NodeId>,
}

pub(crate) struct NoteGraph<'a> {
    nodes: Vec<NoteNode<'a>>,
    links: Vec<Link>,
    outgoing: Adjacency,
    incoming: Adjacency,
    /// Names no node has, the code an `elements:` points at aside.
    pub(crate) unresolved: usize,
    /// Names two nodes share, names no node has and lines no reader could use.
    pub(crate) issues: usize,
}

fn text_of<'a>(frontmatter: &'a Frontmatter, key: &str) -> Option<&'a str> {
    frontmatter
        .text(key)
        .map(trim)
        .filter(|text| !text.is_empty())
}

fn names_of<'a>(nodes: &[NoteNode<'a>]) -> HashMap<&'a str, Named> {
    let mut names: HashMap<&'a str, Named> = HashMap::with_capacity(nodes.len() * 2);
    for (index, node) in nodes.iter().enumerate() {
        let id = NodeId::from_index(index);
        let slug = node.slug;
        let last = slug.rsplit('/').next().unwrap_or(slug);
        let declared = text_of(node.frontmatter, "slug").unwrap_or_default();
        for name in [slug, last, declared] {
            let key = trim(name);
            if key.is_empty() {
                continue;
            }
            let holder = names.entry(key).or_insert(Named {
                slug: None,
                only: Some(id),
            });
            if holder.only != Some(id) {
                holder.only = None;
            }
            if key == slug {
                holder.slug = Some(id);
            }
        }
    }
    names
}

impl<'a> NoteGraph<'a> {
    /// The graph of the notes that are nodes, which are those with a `kind:` that says something.
    /// O(the notes and their references).
    pub(crate) fn of<N: VaultNote>(vault_notes: &'a [N]) -> Self {
        let mut nodes: Vec<NoteNode<'a>> = vault_notes
            .iter()
            .filter_map(|note| {
                let frontmatter = note.frontmatter();
                let kind = frontmatter.text("kind")?;
                (!trim(kind).is_empty()).then(|| NoteNode {
                    slug: note.slug(),
                    kind,
                    frontmatter,
                    unreadable_lines: note
                        .issues()
                        .iter()
                        .filter(|issue| issue.code == UNREADABLE_LINE)
                        .count(),
                    domain: None,
                })
            })
            .collect();
        nodes.par_sort_by_cached_key(|node| sort_key(node.slug));

        let names = names_of(&nodes);
        let shared_names = names.values().filter(|named| named.only.is_none()).count();
        let unreadable_lines: usize = nodes.iter().map(|node| node.unreadable_lines).sum();
        for node in &mut nodes {
            // A domain's own slug is its name even where another note answers to it too.
            node.domain = text_of(node.frontmatter, "domain")
                .and_then(|name| names.get(name))
                .and_then(|named| named.slug.or(named.only));
        }

        let read: Vec<(Link, bool)> = nodes
            .par_iter()
            .enumerate()
            .flat_map_iter(|(index, node)| {
                let names = &names;
                neighbor_refs(node.frontmatter)
                    .into_iter()
                    .map(move |neighbor| {
                        let to = names
                            .get(neighbor.reference.as_str())
                            .and_then(|named| named.only);
                        let is_code =
                            neighbor.key == "elements" && is_path_like(&neighbor.reference);
                        let link = Link {
                            from: NodeId::from_index(index),
                            to,
                            via: neighbor.key,
                        };
                        (link, to.is_none() && !is_code)
                    })
            })
            .collect();
        let unresolved = read.iter().filter(|(_, dangling)| *dangling).count();
        let links: Vec<Link> = read.into_iter().map(|(link, _)| link).collect();
        let by_place = || {
            links
                .iter()
                .enumerate()
                .map(|(index, link)| (EdgeId::from_index(index), link))
        };
        let outgoing = Adjacency::of(nodes.len(), by_place().map(|(id, link)| (link.from, id)));
        let incoming = Adjacency::of(
            nodes.len(),
            by_place().filter_map(|(id, link)| link.to.map(|to| (to, id))),
        );
        Self {
            issues: shared_names + unresolved + unreadable_lines,
            unresolved,
            nodes,
            links,
            outgoing,
            incoming,
        }
    }

    pub(crate) fn len(&self) -> usize {
        self.nodes.len()
    }

    pub(crate) fn slug(&self, node: NodeId) -> &'a str {
        self.nodes.get(node.index()).map_or("", |node| node.slug)
    }
}

impl GraphShape for NoteGraph<'_> {
    fn node_count(&self) -> usize {
        self.len()
    }

    fn slug_of(&self, node: NodeId) -> &str {
        self.slug(node)
    }

    fn kind_of(&self, node: NodeId) -> &str {
        self.nodes.get(node.index()).map_or("", |node| node.kind)
    }

    fn domain_named_by(&self, node: NodeId) -> Option<NodeId> {
        self.nodes.get(node.index()).and_then(|node| node.domain)
    }

    fn link_count(&self) -> usize {
        self.links.len()
    }

    #[expect(
        clippy::indexing_slicing,
        reason = "ids are made by this graph from its own lists"
    )]
    fn link(&self, edge: EdgeId) -> Link {
        self.links[edge.index()]
    }

    fn leaving(&self, node: NodeId) -> &[EdgeId] {
        self.outgoing.at(node)
    }

    fn arriving(&self, node: NodeId) -> &[EdgeId] {
        self.incoming.at(node)
    }
}
