//! The hash that says whether a graph is the one an agent last read: the SHA-256 of what makes the
//! graph, written as JSON and hashed as it is written, so a vault of fifty thousand nodes is never
//! held a second time as text.

use std::io;

use rayon::iter::{IndexedParallelIterator, ParallelIterator};
use rayon::slice::ParallelSlice;
use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};
use sha2::{Digest, Sha256};

use crate::compiled_graph::{CompiledGraph, EdgeId};

/// Bumped when what the hash covers changes, so the hash of a changed definition never equals one
/// of the old.
pub const COMPILER_VERSION: u32 = 2;

struct HashWriter(Sha256);

impl io::Write for HashWriter {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.update(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

struct CoveredNode<'a>(&'a crate::compiled_graph::Node);

impl Serialize for CoveredNode<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let node = self.0;
        let mut map = serializer.serialize_map(None)?;
        map.serialize_entry("uid", &node.uid())?;
        if !node.merged_uids().is_empty() {
            map.serialize_entry("merged_uids", &node.merged_uids())?;
        }
        map.serialize_entry("slug", &node.slug())?;
        map.serialize_entry("kind", &node.kind())?;
        map.serialize_entry("title", &node.title())?;
        if let Some(domain) = node.domain() {
            map.serialize_entry("domain", domain)?;
        }
        map.serialize_entry("outDegree", &node.out_degree)?;
        map.serialize_entry("inDegree", &node.in_degree)?;
        map.end()
    }
}

/// The hash of `graph`, in lowercase hex. The graph's own hash field is not part of it.
pub(crate) fn hash_graph(graph: &CompiledGraph) -> String {
    let digest = hash_in_runs(graph, ELEMENTS_PER_RUN);
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        hex.push(char::from_digit(u32::from(byte >> 4), 16).unwrap_or('0'));
        hex.push(char::from_digit(u32::from(byte & 15), 16).unwrap_or('0'));
    }
    hex
}

/// Nodes or edges written as one text by one core.
const ELEMENTS_PER_RUN: usize = 512;
/// Runs written at once, so a window of the graph's text, never all of it, is held.
const RUNS_PER_WINDOW: usize = 16;

/// The SHA-256 of `{"version","nodes","edges","aliases","ambiguousAliases","issues"}` as compact
/// JSON. The node and edge lists, nearly all of the text, are written in runs on every core and
/// hashed in their order, which gives the bytes a single writer gives.
fn hash_in_runs(graph: &CompiledGraph, per_run: usize) -> Vec<u8> {
    let mut writer = HashWriter(Sha256::new());
    writer.0.update(b"{\"version\":");
    write_json(&mut writer, &COMPILER_VERSION);
    writer.0.update(b",\"nodes\":");
    hash_list(&mut writer.0, graph.nodes(), per_run, |_, node, text| {
        write_json(text, &CoveredNode(node));
    });
    writer.0.update(b",\"edges\":");
    hash_list(&mut writer.0, graph.edges(), per_run, |index, _, text| {
        write_json(text, &graph.edge_view(EdgeId::from_index(index)));
    });
    writer.0.update(b",\"aliases\":");
    write_json(&mut writer, &graph.aliases());
    writer.0.update(b",\"ambiguousAliases\":");
    write_json(&mut writer, graph.ambiguous_aliases());
    writer.0.update(b",\"issues\":");
    write_json(&mut writer, graph.issues());
    writer.0.update(b"}");
    writer.0.finalize().to_vec()
}

fn write_json<W: io::Write, T: Serialize + ?Sized>(writer: W, value: &T) {
    // Text and numbers always write, and neither a hash nor a `Vec` refuses bytes.
    let _ = answer_format::json::to_writer(writer, value);
}

/// Hashes `items` as a JSON array, `write` putting the item at an index into a text: O(n) work,
/// with at most two windows of `per_run * RUNS_PER_WINDOW` items' text held at a time. A window
/// is hashed while the next is written, so the cores do not wait on the one hash.
fn hash_list<T: Sync>(
    hasher: &mut Sha256,
    items: &[T],
    per_run: usize,
    write: impl Fn(usize, &T, &mut Vec<u8>) + Sync,
) {
    hasher.update(b"[");
    let per_run = per_run.max(1);
    let per_window = per_run * RUNS_PER_WINDOW;
    let write_window = |window_at: usize, window: &[T]| -> Vec<Vec<u8>> {
        let window_start = window_at * per_window;
        window
            .par_chunks(per_run)
            .enumerate()
            .map(|(run_at, run)| {
                let run_start = window_start + run_at * per_run;
                let mut text = Vec::new();
                for (offset, item) in run.iter().enumerate() {
                    if offset > 0 {
                        text.push(b',');
                    }
                    write(run_start + offset, item, &mut text);
                }
                text
            })
            .collect()
    };
    let mut hashed_any = false;
    let mut hash_runs = |hasher: &mut Sha256, runs: &[Vec<u8>]| {
        for text in runs {
            if hashed_any {
                hasher.update(b",");
            }
            hasher.update(text);
            hashed_any = true;
        }
    };
    let mut written: Vec<Vec<u8>> = Vec::new();
    for (window_at, window) in items.chunks(per_window).enumerate() {
        let previous = std::mem::take(&mut written);
        let ((), next) = rayon::join(
            || hash_runs(hasher, &previous),
            || write_window(window_at, window),
        );
        written = next;
    }
    hash_runs(hasher, &written);
    hasher.update(b"]");
}

#[cfg(test)]
mod tests {
    #![expect(
        clippy::disallowed_methods,
        reason = "the tests plant the files of a vault, which the document cache then reads"
    )]

    use std::fs;

    use confined_files::VaultRoot;
    use serde::ser::SerializeSeq;
    use vault_document::{DocumentCache, LoadedVault};

    use super::*;

    /// The graph's covered fields written by one serializer, as the hash was first defined.
    struct Whole<'a>(&'a CompiledGraph);

    struct Nodes<'a>(&'a CompiledGraph);

    struct Edges<'a>(&'a CompiledGraph);

    impl Serialize for Whole<'_> {
        fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
            let mut map = serializer.serialize_map(Some(6))?;
            map.serialize_entry("version", &COMPILER_VERSION)?;
            map.serialize_entry("nodes", &Nodes(self.0))?;
            map.serialize_entry("edges", &Edges(self.0))?;
            map.serialize_entry("aliases", &self.0.aliases())?;
            map.serialize_entry("ambiguousAliases", self.0.ambiguous_aliases())?;
            map.serialize_entry("issues", self.0.issues())?;
            map.end()
        }
    }

    impl Serialize for Nodes<'_> {
        fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
            let mut seq = serializer.serialize_seq(Some(self.0.nodes().len()))?;
            for node in self.0.nodes() {
                seq.serialize_element(&CoveredNode(node))?;
            }
            seq.end()
        }
    }

    impl Serialize for Edges<'_> {
        fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
            let mut seq = serializer.serialize_seq(Some(self.0.edges().len()))?;
            for id in self.0.edge_ids() {
                seq.serialize_element(&self.0.edge_view(id))?;
            }
            seq.end()
        }
    }

    fn uid(number: usize) -> String {
        format!("{number:08x}-0000-4000-8000-000000000000")
    }

    fn compiled(files: &[(String, String)]) -> CompiledGraph {
        let directory = tempfile::tempdir().expect("temp dir");
        for (name, text) in files {
            let path = directory.path().join(name);
            fs::create_dir_all(path.parent().expect("parent")).expect("folder");
            fs::write(path, text).expect("file");
        }
        let root = VaultRoot::open(directory.path()).expect("vault");
        let vault = LoadedVault::load(&root, &DocumentCache::new()).expect("reads");
        crate::compile(vault.documents()).expect("compiles")
    }

    /// Nodes with every covered field: merged uids, domains, resolved, external and dangling
    /// edges, a relation note, a name two nodes share, and text JSON escapes.
    fn varied_vault(count: usize) -> Vec<(String, String)> {
        let mut files = vec![(
            "domains/hub.md".to_string(),
            format!("---\nuid: {}\nkind: domain\ntitle: Hub\n---\n", uid(0)),
        )];
        for number in 1..count {
            let folder = if number % 2 == 0 {
                "capabilities"
            } else {
                "elements"
            };
            let merged = if number % 5 == 0 {
                format!("merged_uids:\n  - {}\n", uid(100_000 + number))
            } else {
                String::new()
            };
            files.push((
                format!("{folder}/n{number}/shared.md"),
                format!(
                    "---\nuid: {}\nkind: {}\ntitle: \"Node \\\"{number}\\\" ü\"\ndomain: hub\n{merged}\
                     depends_on:\n  - shared\n  - missing-{number}\nelements:\n  - src/n{number}.ts\n\
                     relation_notes:\n  hub: Because \"hub\" holds it\n---\n",
                    uid(number),
                    folder.trim_end_matches('s').replace("capabilitie", "capability"),
                ),
            ));
        }
        files
    }

    fn whole_hash(graph: &CompiledGraph) -> Vec<u8> {
        let mut text = Vec::new();
        write_json(&mut text, &Whole(graph));
        Sha256::digest(&text).to_vec()
    }

    #[test]
    fn hashing_in_runs_gives_the_hash_of_the_whole_text() {
        let graph = compiled(&varied_vault(23));
        assert!(graph.edges().len() > 40 && !graph.issues().is_empty());
        assert!(!graph.ambiguous_aliases().is_empty());
        let whole = whole_hash(&graph);
        for per_run in [1, 2, 3, 7, graph.edges().len(), graph.edges().len() + 1] {
            assert_eq!(hash_in_runs(&graph, per_run), whole, "{per_run} per run");
        }
    }

    #[test]
    fn a_graph_without_edges_hashes_its_empty_list() {
        let graph = compiled(&[(
            "domains/alone.md".to_string(),
            format!("---\nuid: {}\nkind: domain\ntitle: Alone\n---\n", uid(1)),
        )]);
        assert!(graph.edges().is_empty());
        assert_eq!(hash_in_runs(&graph, 1), whole_hash(&graph));
    }
}
