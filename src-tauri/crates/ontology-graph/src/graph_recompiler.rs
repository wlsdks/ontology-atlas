//! Compiling a vault again from the graph it had before: when the changed files keep node identity,
//! node order, names, aliases and every unchanged node's edges stay as a full compile makes them.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use answer_format::collation::compare_text;
use vault_document::LoadedDocument;

use crate::compile_issue::sort_issues;
use crate::compiled_graph::{CompiledGraph, Edge, Node, NodeId, Target, find_exact};
use crate::graph_compiler::{Parts, compile, edges_of, finish, malformed_issues, node_of};
use crate::identity_error::IdentityError;

/// Up to this many changed files, or an eighth of the vault when that is more, the graph is
/// patched; past it a full compile reads about as much.
const PATCHED_AT_MOST: usize = 64;

/// Compiles `documents`, the vault now, given `previous`, the graph compiled from
/// `previous_documents`. The answer is the graph [`compile`] gives for `documents`. Patching is
/// O(n + e + c·log e + i·log i) for c changed edges and i issues; else a full compile runs.
pub fn recompile(
    previous: CompiledGraph,
    previous_documents: Vec<LoadedDocument>,
    documents: &[LoadedDocument],
) -> Result<CompiledGraph, IdentityError> {
    let patching = patchable(&previous, &previous_documents, documents);
    // The old reads and graph go before the new graph is made, so the two are not held at once.
    drop(previous_documents);
    match patching {
        Some((changed, places)) => Ok(patch(previous, documents, &changed, &places)),
        None => {
            drop(previous);
            compile(documents)
        }
    }
}

/// The positions of the documents that changed, and each node's place, when the graph can be
/// patched for them: the vault lists as many files, each changed one keeps its identity, no other
/// document shares its slug, and no two nodes share one.
fn patchable<'a>(
    previous: &CompiledGraph,
    previous_documents: &[LoadedDocument],
    documents: &'a [LoadedDocument],
) -> Option<(Vec<usize>, HashMap<&'a str, usize>)> {
    if previous_documents.len() != documents.len() {
        return None;
    }
    let changed: Vec<usize> = previous_documents
        .iter()
        .zip(documents)
        .enumerate()
        .filter(|(_, (old, new))| !old.is_same_read(new))
        .map(|(at, _)| at)
        .collect();
    if changed.len() > PATCHED_AT_MOST.max(documents.len() / 8) {
        return None;
    }
    let mut slugs: HashSet<&str> = HashSet::with_capacity(changed.len());
    for &at in &changed {
        let (old, new) = (previous_documents.get(at)?, documents.get(at)?);
        if !keeps_identity(old, new) || !slugs.insert(new.slug()) {
            return None;
        }
        if new.node_kind().is_some()
            && find_exact(&previous.nodes, new.slug(), Node::slug).is_none()
        {
            return None;
        }
    }
    let sharing = documents
        .iter()
        .filter(|document| slugs.contains(document.slug()))
        .count();
    if sharing != changed.len() {
        return None;
    }
    // Two node files can hold one slug (an NFD and an NFC name) with other files listed between
    // them; a node's place by slug would then be wrong, and only a full compile orders them.
    let places = node_places(documents);
    (places.len() == previous.nodes.len()).then_some((changed, places))
}

/// Whether `new` keeps everything of `old` that node identity, the node order and the names are
/// made of.
fn keeps_identity(old: &LoadedDocument, new: &LoadedDocument) -> bool {
    let (was, is) = (old.frontmatter(), new.frontmatter());
    old.slug() == new.slug()
        && old.node_kind().is_some() == new.node_kind().is_some()
        && was.get("uid") == is.get("uid")
        && was.get("merged_uids") == is.get("merged_uids")
        && was.text("slug") == is.text("slug")
}

/// The text a full compile orders an edge by: `from:via:to:ref`, `to` the slug it reaches or the
/// reference as written.
fn order_key(edge: &Edge, nodes: &[Node]) -> String {
    let slug = |node: NodeId| nodes.get(node.index()).map(Node::slug).unwrap_or_default();
    let to = match edge.target {
        Target::Node(node) => slug(node),
        Target::External | Target::Unresolved => &edge.reference,
    };
    [slug(edge.from), edge.via, to, &edge.reference].join(":")
}

/// An edge read again from a changed node, with where a full compile meets it: the node's place
/// among the vault's nodes, and its order key.
struct ReadEdge {
    at: usize,
    key: String,
    edge: Edge,
}

/// Each node's place among the vault's nodes, by slug.
fn node_places(documents: &[LoadedDocument]) -> HashMap<&str, usize> {
    documents
        .iter()
        .filter(|document| document.node_kind().is_some())
        .enumerate()
        .map(|(at, document)| (document.slug(), at))
        .collect()
}

fn patch(
    previous: CompiledGraph,
    documents: &[LoadedDocument],
    changed: &[usize],
    places: &HashMap<&str, usize>,
) -> CompiledGraph {
    let CompiledGraph {
        mut nodes,
        names,
        edges,
        aliases,
        ambiguous_aliases,
        mut issues,
        mut canonicalization_actions,
        skipped_non_node_count,
        ..
    } = previous;
    let place_of = |slug: &str| places.get(slug).copied().unwrap_or_default();

    let node_at: Vec<Option<usize>> = changed
        .iter()
        .filter_map(|&at| documents.get(at))
        .map(|document| {
            document
                .node_kind()
                .and_then(|_| places.get(document.slug()).copied())
        })
        .collect();

    let changed_slugs: HashSet<&str> = changed
        .iter()
        .filter_map(|&at| documents.get(at))
        .map(LoadedDocument::slug)
        .collect();
    issues.retain(|issue| {
        issue
            .slug()
            .is_none_or(|slug| !changed_slugs.contains(slug))
    });
    canonicalization_actions.retain(|action| !changed_slugs.contains(action.slug.as_str()));

    let mut changed_nodes: HashSet<NodeId> = HashSet::with_capacity(changed.len());
    let mut read: Vec<ReadEdge> = Vec::new();
    let mut actions_read = Vec::new();
    let mut replaced: Vec<(NodeId, Node)> = Vec::new();
    for (document, at) in changed
        .iter()
        .filter_map(|&at| documents.get(at))
        .zip(&node_at)
    {
        malformed_issues(document, &mut issues);
        let Some(at) = *at else {
            continue;
        };
        let Some(id) = find_exact(&nodes, document.slug(), Node::slug).map(NodeId::from_index)
        else {
            continue;
        };
        let slug_of = |node: NodeId| nodes.get(node.index()).map(Node::slug);
        let document_edges = edges_of(document, Some(id), &names, slug_of);
        issues.extend(document_edges.dangling);
        actions_read.extend(document_edges.canonicalization);
        for (range, edge) in document_edges.edges {
            let key = document_edges
                .order_keys
                .get(range)
                .unwrap_or_default()
                .to_string();
            read.push(ReadEdge { at, key, edge });
        }
        changed_nodes.insert(id);
        replaced.push((id, node_of(document)));
    }
    // Read in the vault's order; the stable sort keeps that order among equal keys, as a full
    // compile does.
    read.sort_by(|left, right| compare_text(&left.key, &right.key));

    // The kept edges are in order key, then node place: each read edge goes where that order puts
    // it, found by a binary search, so only O(c·log e) keys are written.
    let kept: Vec<Edge> = edges
        .into_iter()
        .filter(|edge| !changed_nodes.contains(&edge.from))
        .collect();
    let comes_before = |edge: &Edge, read_edge: &ReadEdge| match compare_text(
        &order_key(edge, &nodes),
        &read_edge.key,
    ) {
        Ordering::Less => true,
        Ordering::Greater => false,
        Ordering::Equal => {
            let slug = nodes
                .get(edge.from.index())
                .map(Node::slug)
                .unwrap_or_default();
            place_of(slug) < read_edge.at
        }
    };
    let places_in_kept: Vec<usize> = read
        .iter()
        .map(|read_edge| kept.partition_point(|edge| comes_before(edge, read_edge)))
        .collect();
    let mut merged: Vec<Edge> = Vec::with_capacity(kept.len() + read.len());
    let mut kept = kept.into_iter();
    let mut moved = 0;
    for (read_edge, place) in read.into_iter().zip(places_in_kept) {
        merged.extend(kept.by_ref().take(place - moved));
        moved = place;
        merged.push(read_edge.edge);
    }
    merged.extend(kept);

    for (id, node) in replaced {
        if let Some(slot) = nodes.get_mut(id.index()) {
            *slot = node;
        }
    }

    // Actions keep the order of the nodes they rewrite in the vault.
    if !actions_read.is_empty() {
        canonicalization_actions.extend(actions_read);
        canonicalization_actions.sort_by_key(|action| place_of(&action.slug));
    }

    sort_issues(&mut issues);
    finish(Parts {
        nodes,
        edges: merged,
        names,
        aliases,
        ambiguous_aliases,
        issues,
        canonicalization_actions,
        skipped_non_node_count,
    })
}

#[cfg(test)]
mod tests {
    #![allow(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "these tests write a vault's files and read them back through the document cache"
    )]

    use std::fmt::Write as _;
    use std::fs;
    use std::path::Path;

    use confined_files::VaultRoot;
    use vault_document::{DocumentCache, LoadedVault};

    use super::*;
    use crate::compile_answer::{CompileRequest, compile_answer};

    fn next(seed: &mut u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed
    }

    fn pick<'a>(seed: &mut u64, items: &[&'a str]) -> &'a str {
        let at = usize::try_from(next(seed) % items.len() as u64).unwrap_or(0);
        items.get(at).copied().unwrap_or_default()
    }

    const SLUGS: [&str; 16] = [
        "capabilities/pay",
        "capabilities/refund",
        "capabilities/a\u{ad}b",
        "capabilities/ab",
        "elements/ledger",
        "elements/pay",
        "elements/queue",
        "domains/billing",
        "domains/shop",
        "notes/readme",
        "notes/pay",
        "capabilities/sub/ledger",
        "elements/x y",
        "capabilities/search",
        "elements/caf\u{e9}",
        "elements/cafe\u{301}",
    ];
    const NAMES: [&str; 16] = [
        "capabilities/pay",
        "pay",
        "ledger",
        "elements/ledger",
        "refund",
        "ab",
        "a\u{ad}b",
        "billing",
        "domains/shop",
        "ghost",
        "src/pay.ts",
        "  queue ",
        "x y",
        "search",
        "sub/ledger",
        "notes/readme",
    ];

    fn list(seed: &mut u64) -> String {
        let length = next(seed) % 5;
        let items: Vec<String> = (0..length)
            .map(|_| format!("\"{}\"", pick(seed, &NAMES)))
            .collect();
        format!("[{}]", items.join(", "))
    }

    /// One file: a node with relations, notes and names drawn from `seed`, or a plain page. What
    /// its identity is made of is drawn from `era` alone, so most edits keep it.
    fn file_text(seed: &mut u64, era: u64, uid: usize, generation: u64) -> String {
        let mut identity = era.wrapping_mul(0x2545_F491_4F6C_DD1D) | 1;
        let identity = &mut identity;
        let mut text = String::from("---\n");
        if !next(identity).is_multiple_of(9) {
            // Now and then a uid another file holds, or a merged uid that is one.
            let held = if next(identity).is_multiple_of(80) {
                (uid + 1) % SLUGS.len()
            } else {
                uid
            };
            let _ = writeln!(text, "uid: {held:08x}-0000-4000-8000-000000000000");
            let kind = pick(seed, &["capability", "element", "domain", "capability"]);
            let _ = writeln!(text, "kind: {kind}");
        }
        let _ = writeln!(text, "title: \"Node {uid} {}\"", next(seed) % 3);
        match next(identity) % 6 {
            0 => {
                let _ = writeln!(
                    text,
                    "slug: {}",
                    pick(identity, &["pay", "shared", "ledger"])
                );
            }
            1 => {
                let merged = if next(identity).is_multiple_of(12) {
                    (uid + 3) % SLUGS.len()
                } else {
                    uid + 500
                };
                let _ = writeln!(
                    text,
                    "merged_uids: [{merged:08x}-0000-4000-8000-000000000000]"
                );
            }
            _ => {}
        }
        for key in ["depends_on", "elements", "capabilities"] {
            match next(seed) % 7 {
                0..=2 => {}
                3 => {
                    let _ = writeln!(text, "{key}: {}", pick(seed, &NAMES));
                }
                _ => {
                    let _ = writeln!(text, "{key}: {}", list(seed));
                }
            }
        }
        if next(seed).is_multiple_of(3) {
            let _ = writeln!(
                text,
                "domain: {}",
                pick(seed, &["billing", "shop", "ghost"])
            );
        }
        if next(seed).is_multiple_of(3) {
            let _ = writeln!(
                text,
                "relation_notes: {{ {}: \"why {}\" }}",
                pick(seed, &["pay", "ledger", "ghost", "capabilities/pay"]),
                next(seed) % 4
            );
        }
        let _ = write!(text, "---\nBody {generation}.\n");
        text
    }

    fn read(folder: &Path, cache: &DocumentCache) -> Vec<LoadedDocument> {
        let root = VaultRoot::open(folder).expect("vault");
        LoadedVault::load(&root, cache)
            .expect("reads")
            .documents()
            .to_vec()
    }

    /// Everything a reader of the graph can see of it.
    fn snapshot(graph: &CompiledGraph) -> String {
        let request = CompileRequest {
            full: Some(true),
            include_indexes: Some(true),
            ..CompileRequest::default()
        };
        let answer =
            answer_format::json::to_string(&compile_answer(graph, &request)).expect("writes");
        let adjacency: Vec<_> = (0..graph.nodes().len())
            .map(NodeId::from_index)
            .map(|node| (graph.outgoing(node).to_vec(), graph.incoming(node).to_vec()))
            .collect();
        let resolutions: Vec<_> = NAMES
            .iter()
            .chain(&SLUGS)
            .map(|name| graph.lookup_name(name))
            .collect();
        format!(
            "{answer}\n{}\n{:?}\n{:?}\n{adjacency:?}\n{:?}\n{}\n{}\n{resolutions:?}",
            graph.graph_hash(),
            graph.issues(),
            graph.canonicalization_actions(),
            graph.edge_counts(),
            graph.max_mtime(),
            graph.skipped_non_node_count()
        )
    }

    #[test]
    fn a_patched_graph_is_the_graph_a_full_compile_gives() {
        let mut patched_steps = 0;
        let mut steps = 0;
        for vault_seed in 1..=4u64 {
            let mut seed = vault_seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
            let folder = tempfile::tempdir().expect("folder");
            let cache = DocumentCache::new();
            // The second spelling of one slug comes and goes by the add-or-remove edit.
            let mut present: Vec<usize> = (0..SLUGS.len() - 1).collect();
            let mut eras: Vec<u64> = SLUGS.iter().map(|_| next(&mut seed)).collect();
            let mut write = |seed: &mut u64, at: usize, generation: u64| {
                if let Some(era) = eras.get_mut(at).filter(|_| next(seed).is_multiple_of(4)) {
                    *era = next(seed);
                }
                let era = eras.get(at).copied().unwrap_or_default();
                let slug = SLUGS.get(at).copied().unwrap_or_default();
                let path = folder.path().join(format!("{slug}.md"));
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent).expect("folder");
                }
                fs::write(path, file_text(seed, era, at, generation)).expect("file");
            };
            for &at in &present {
                write(&mut seed, at, 0);
            }
            let mut documents = read(folder.path(), &cache);
            let mut graph = compile(&documents).ok();
            for generation in 1..=40u64 {
                match next(&mut seed) % 10 {
                    0 => {
                        let at = usize::try_from(next(&mut seed) % SLUGS.len() as u64).unwrap_or(0);
                        if present.contains(&at) {
                            present.retain(|&kept| kept != at);
                            let slug = SLUGS.get(at).copied().unwrap_or_default();
                            fs::remove_file(folder.path().join(format!("{slug}.md")))
                                .expect("gone");
                        } else {
                            present.push(at);
                            write(&mut seed, at, generation);
                        }
                    }
                    1 => {
                        for _ in 0..3 {
                            let at =
                                present[usize::try_from(next(&mut seed) % present.len() as u64)
                                    .unwrap_or(0)];
                            write(&mut seed, at, generation);
                        }
                    }
                    2 => {
                        // The body alone changes.
                        let at = present
                            [usize::try_from(next(&mut seed) % present.len() as u64).unwrap_or(0)];
                        let slug = SLUGS.get(at).copied().unwrap_or_default();
                        let path = folder.path().join(format!("{slug}.md"));
                        let text = fs::read_to_string(&path).expect("read");
                        fs::write(&path, format!("{text}More {generation}.\n")).expect("file");
                    }
                    _ => {
                        let at = present
                            [usize::try_from(next(&mut seed) % present.len() as u64).unwrap_or(0)];
                        write(&mut seed, at, generation);
                    }
                }
                let now = read(folder.path(), &cache);
                let full = compile(&now);
                let again = match graph.take() {
                    Some(previous) => {
                        if patchable(&previous, &documents, &now).is_some() {
                            patched_steps += 1;
                        }
                        recompile(previous, documents.clone(), &now)
                    }
                    None => compile(&now),
                };
                steps += 1;
                match (&full, &again) {
                    (Ok(full), Ok(again)) => assert_eq!(
                        snapshot(again),
                        snapshot(full),
                        "vault {vault_seed}, step {generation}"
                    ),
                    (Err(full), Err(again)) => assert_eq!(again.to_string(), full.to_string()),
                    _ => panic!("vault {vault_seed}, step {generation}: one compile failed"),
                }
                graph = again.ok();
                documents = now;
            }
        }
        assert!(
            patched_steps * 4 > steps,
            "{patched_steps} of {steps} steps were patched"
        );
    }

    #[test]
    fn an_edit_that_takes_another_nodes_uid_fails_as_a_full_compile_does() {
        let own = |at: usize| format!("uid: {at:08x}-0000-4000-8000-000000000000");
        for taken in [
            own(1),
            format!(
                "{}\nmerged_uids: [00000001-0000-4000-8000-000000000000]",
                own(0)
            ),
        ] {
            let folder = tempfile::tempdir().expect("folder");
            let write = |name: &str, identity: &str| {
                let text = format!("---\n{identity}\nkind: element\ntitle: T\n---\nBody.\n");
                fs::write(folder.path().join(format!("{name}.md")), text).expect("file");
            };
            write("first", &own(0));
            write("second", &own(1));
            let cache = DocumentCache::new();
            let documents = read(folder.path(), &cache);
            let graph = compile(&documents).expect("compiles");
            write("first", &taken);
            let now = read(folder.path(), &cache);
            let full = compile(&now).map(|graph| snapshot(&graph));
            let again = recompile(graph, documents, &now).map(|graph| snapshot(&graph));
            assert!(full.is_err(), "{taken}");
            assert_eq!(
                again.map_err(|error| error.to_string()),
                full.map_err(|error| error.to_string())
            );
        }
    }

    #[test]
    fn an_edit_that_drops_a_nodes_kind_drops_the_node_and_its_edges() {
        let folder = tempfile::tempdir().expect("folder");
        let write = |name: &str, at: usize, kind: &str| {
            let text = format!(
                "---\nuid: {at:08x}-0000-4000-8000-000000000000\n{kind}title: T\ndepends_on: [\"second\"]\n---\nBody.\n"
            );
            fs::write(folder.path().join(format!("{name}.md")), text).expect("file");
        };
        write("first", 0, "kind: element\n");
        write("second", 1, "kind: element\n");
        let cache = DocumentCache::new();
        let documents = read(folder.path(), &cache);
        let graph = compile(&documents).expect("compiles");
        write("first", 0, "");
        let now = read(folder.path(), &cache);
        let full = compile(&now).expect("compiles");
        let again = recompile(graph, documents, &now).expect("compiles");
        assert_eq!(snapshot(&again), snapshot(&full));
    }

    /// Writes `spellings` as element nodes depending on `list`, edits the one at `edited`, and
    /// compares the graph made again with a full compile.
    fn assert_an_edit_compiles_as_whole(spellings: &[&str], list: &str, edited: usize) {
        let folder = tempfile::tempdir().expect("folder");
        fs::create_dir_all(folder.path().join("elements")).expect("folder");
        let write = |at: usize, body: &str| {
            let slug = spellings.get(at).copied().unwrap_or_default();
            let text = format!(
                "---\nuid: {at:08x}-0000-4000-8000-000000000000\nkind: element\ntitle: T{at}\ndepends_on: {list}\n---\n{body}\n"
            );
            fs::write(folder.path().join(format!("{slug}.md")), text).expect("file");
        };
        for at in 0..spellings.len() {
            write(at, "Body.");
        }
        let cache = DocumentCache::new();
        let documents = read(folder.path(), &cache);
        let graph = compile(&documents).expect("compiles");
        write(edited, "Body again.");
        let now = read(folder.path(), &cache);
        let full = compile(&now).expect("compiles");
        let again = recompile(graph, documents, &now).expect("compiles");
        assert_eq!(snapshot(&again), snapshot(&full), "{spellings:?}");
    }

    #[test]
    fn a_file_whose_slug_another_spelling_shares_is_compiled_whole() {
        let spellings = ["elements/caf\u{e9}", "elements/cafe\u{301}", "elements/pay"];
        assert_an_edit_compiles_as_whole(&spellings, "[\"pay\"]", 0);
    }

    #[test]
    fn a_node_whose_slug_a_page_shares_keeps_the_pages_issues() {
        let folder = tempfile::tempdir().expect("folder");
        fs::create_dir_all(folder.path().join("elements")).expect("folder");
        let node = |body: &str| {
            format!(
                "---\nuid: 00000000-0000-4000-8000-000000000000\nkind: element\ntitle: T\n---\n{body}\n"
            )
        };
        let path = folder.path().join("elements/caf\u{e9}.md");
        fs::write(&path, node("Body.")).expect("file");
        let page = "---\ntitle: Page\ndepends_on: pay\n---\nBody.\n";
        fs::write(folder.path().join("elements/cafe\u{301}.md"), page).expect("file");
        // A normalization-insensitive disk (APFS) stores both spellings as one file, so the page
        // replaced the node and no two files share the slug there.
        let files = fs::read_dir(folder.path().join("elements"))
            .expect("folder")
            .count();
        if files < 2 {
            return;
        }
        let cache = DocumentCache::new();
        let documents = read(folder.path(), &cache);
        let graph = compile(&documents).expect("compiles");
        fs::write(&path, node("Body again.")).expect("file");
        let now = read(folder.path(), &cache);
        let full = compile(&now).expect("compiles");
        assert!(!full.issues().is_empty());
        let again = recompile(graph, documents, &now).expect("compiles");
        assert_eq!(snapshot(&again), snapshot(&full));
    }

    #[test]
    fn a_file_listed_between_two_spellings_of_one_slug_keeps_the_vaults_order() {
        // The vault lists raw names, so each middle file sorts between the NFD and NFC names.
        let actions = [
            "elements/cafe\u{301}",
            "elements/caff",
            "elements/caf\u{e9}",
            "elements/pay",
        ];
        assert_an_edit_compiles_as_whole(&actions, "[\"pay\", \"pay\"]", 1);
        let edges = [
            "elements/cafe\u{301}",
            "elements/caf\u{ad}\u{e9}",
            "elements/caf\u{e9}",
            "elements/pay",
        ];
        assert_an_edit_compiles_as_whole(&edges, "[\"pay\"]", 1);
    }

    #[test]
    fn an_edge_tied_with_another_nodes_edge_keeps_the_vaults_order() {
        let folder = tempfile::tempdir().expect("folder");
        fs::create_dir_all(folder.path().join("capabilities")).expect("folder");
        let tied = [
            "capabilities/ab",
            "capabilities/a\u{ad}b",
            "capabilities/pay",
        ];
        let write = |at: usize, body: &str| {
            let slug = tied.get(at).copied().unwrap_or_default();
            let text = format!(
                "---\nuid: {at:08x}-0000-4000-8000-000000000000\nkind: capability\ntitle: T\ndepends_on: [\"pay\"]\n---\n{body}\n"
            );
            fs::write(folder.path().join(format!("{slug}.md")), text).expect("file");
        };
        for at in 0..tied.len() {
            write(at, "Body.");
        }
        let cache = DocumentCache::new();
        let mut documents = read(folder.path(), &cache);
        let mut graph = compile(&documents).expect("compiles");
        for (round, at) in [0, 1, 0, 1].into_iter().enumerate() {
            write(at, &format!("Body {round}."));
            let now = read(folder.path(), &cache);
            assert!(patchable(&graph, &documents, &now).is_some());
            let full = compile(&now).expect("compiles");
            let patched = recompile(graph, documents.clone(), &now).expect("compiles");
            assert_eq!(snapshot(&patched), snapshot(&full), "round {round}");
            graph = patched;
            documents = now;
        }
    }
}
