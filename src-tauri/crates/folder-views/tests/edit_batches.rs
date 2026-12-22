//! A list that followed 200 random batches of changes equals the list made whole of the same
//! folder, after every one of them.

#![expect(
    clippy::indexing_slicing,
    reason = "a helper outside a test fails it by panicking"
)]

mod support;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::Arc;

use folder_views::{
    AgentFindings, Collection, Concept, ConceptGraph, ConceptKind, Document, DocumentTree,
    FolderDocuments, FolderSplices, IndexTree, NameOrder, ReaderClock, RelatedDocuments, RelatedTo,
    Relation, RelationKind, SourceDoubt, SourceGrouping, SourceGroups, SourceSort,
    SourceSortColumn, Splice, TreeEntry, TreeEntryKind, TreeGroup, TreeOrder, TreeSort, WikiEntry,
    WikiGroup, WikiIndex, WikiPage, capabilities_under, degrees, domain_census, map_census,
    nearest_domains, project_metrics, realm_ledger, source_table,
};
use serde::Deserialize;
use support::{
    Draws, HeldConcept, HeldDocument, HeldFolder, HeldGraph, HeldRelation, HeldSource,
    HeldWikiPage, name_order, recorded,
};

const BATCHES: usize = 200;

#[derive(Deserialize)]
struct Recorded {
    input: HeldFolder,
}

fn folder() -> HeldFolder {
    recorded::<Recorded>("generated-90").input
}

/// Runs to change a list of `length` rows by, with how many rows take the place of each.
fn drawn_runs(draws: &mut Draws, length: usize) -> Vec<(usize, usize, usize)> {
    let mut runs = Vec::new();
    let mut from = 0;
    for _ in 0..=draws.below(4) {
        let position = from + draws.below(length - from + 1);
        let removed = draws.below(4).min(length - position);
        let added = if draws.one_in(2) {
            removed
        } else {
            draws.below(4)
        };
        runs.push((position, removed, added));
        from = position + removed;
    }
    runs
}

/// The list the runs leave, changed the plain way.
fn changed<Row: Clone>(rows: &[Row], runs: &[Splice<Row>]) -> Vec<Row> {
    let mut rows = rows.to_vec();
    for run in runs.iter().rev() {
        rows.splice(run.position..run.position + run.removed, run.rows.clone());
    }
    rows
}

fn borrowed<'a, Row, Borrowed>(
    runs: &'a [Splice<Row>],
    row: impl Fn(&'a Row) -> Borrowed,
) -> Vec<Splice<Borrowed>> {
    runs.iter()
        .map(|run| Splice {
            position: run.position,
            removed: run.removed,
            rows: run.rows.iter().map(&row).collect(),
        })
        .collect()
}

const KINDS: [&str; 8] = [
    "project",
    "domain",
    "domain",
    "capability",
    "element",
    "document",
    "vault-readme",
    "idea",
];
const RELATIONS: [&str; 6] = [
    "contains",
    "contains",
    "contains",
    "belongs_to",
    "depends_on",
    "describes",
];

/// Changes both lists; a concept that stays may come back with another name, kind or place.
fn changed_concepts(
    draws: &mut Draws,
    held: &HeldGraph,
    fresh: &mut usize,
) -> Vec<Splice<HeldConcept>> {
    let runs = drawn_runs(draws, held.concepts.len());
    let mut leaving: Vec<&HeldConcept> = runs
        .iter()
        .flat_map(|&(position, removed, _)| &held.concepts[position..position + removed])
        .collect();
    runs.into_iter()
        .map(|(position, removed, added)| {
            let rows = (0..added).map(|_| {
                let name = draws.pick(&held.concepts).clone();
                let projects = draws.pick(&held.concepts).2.clone();
                let id = if leaving.is_empty() || draws.one_in(3) {
                    *fresh += 1;
                    format!("concept:{fresh}")
                } else {
                    let at = draws.below(leaving.len());
                    leaving.swap_remove(at).0.clone()
                };
                let kind = (*draws.pick(&KINDS)).to_string();
                HeldConcept(id, kind, projects, name.3, name.4, name.5, name.6)
            });
            Splice {
                position,
                removed,
                rows: rows.collect(),
            }
        })
        .collect()
}

fn changed_relations(
    draws: &mut Draws,
    held: &HeldGraph,
    concepts: &[HeldConcept],
) -> Vec<Splice<HeldRelation>> {
    let text =
        |relation: &HeldRelation| (relation.0.clone(), relation.1.clone(), relation.2.clone());
    let mut stated: HashSet<_> = held.relations.iter().map(text).collect();
    drawn_runs(draws, held.relations.len())
        .into_iter()
        .map(|(position, removed, added)| {
            let mut rows = Vec::new();
            for _ in 0..added {
                // An end now and then names a concept that just left the folder, or never was.
                let mut end = || {
                    let all = if draws.one_in(8) {
                        &held.concepts
                    } else {
                        concepts
                    };
                    draws.pick(all).0.clone()
                };
                let (from, to) = (end(), end());
                let relation = HeldRelation(from, to, (*draws.pick(&RELATIONS)).to_string());
                if stated.insert(text(&relation)) {
                    rows.push(relation);
                }
            }
            Splice {
                position,
                removed,
                rows,
            }
        })
        .collect()
}

/// The rows under each container, by id, so that positions may move between two looks.
fn rows_by_container(
    graph: &ConceptGraph,
    index: &IndexTree,
    concepts: &[HeldConcept],
) -> HashMap<Option<String>, Vec<String>> {
    let id = |position: u32| concepts[position as usize].0.clone();
    let all = (0..u32::try_from(concepts.len()).expect("few concepts")).map(Some);
    all.chain([None])
        .map(|container| {
            let rows = index.rows_under(graph, container);
            (container.map(id), rows.into_iter().map(id).collect())
        })
        .collect()
}

fn follow_concepts(mut held: HeldGraph, language: &str, seed: u64, batches: usize) {
    let names = name_order(language);
    let mut draws = Draws(seed);
    let mut fresh = 0;
    let mut graph = held.graph(language);
    let mut index = IndexTree::new(&graph, names);
    for batch in 0..batches {
        if held.concepts.is_empty() {
            return;
        }
        let before = rows_by_container(&graph, &index, &held.concepts);
        let concepts = changed_concepts(&mut draws, &held, &mut fresh);
        let concepts_after = changed(&held.concepts, &concepts);
        if concepts_after.is_empty() {
            return;
        }
        let relations = changed_relations(&mut draws, &held, &concepts_after);
        let touched = graph.update(
            borrowed(&concepts, |concept| concept.row(language)),
            borrowed(&relations, HeldRelation::row),
        );
        let moved = index.update(&graph, names, &touched);
        held = HeldGraph {
            relations: changed(&held.relations, &relations),
            concepts: concepts_after,
        };

        let whole = held.graph(language);
        let whole_index = IndexTree::new(&whole, names);
        let what = format!("seed {seed}, batch {batch}");
        assert_eq!(index.rows(&graph), whole_index.rows(&whole), "{what}");
        assert_eq!(map_census(&graph), map_census(&whole), "{what}");
        assert_eq!(degrees(&graph), degrees(&whole), "{what}");
        assert_eq!(graph.containers(), whole.containers(), "{what}");
        assert_eq!(nearest_domains(&graph), nearest_domains(&whole), "{what}");
        let kinds = [ConceptKind::Domain, ConceptKind::Project];
        assert_eq!(
            domain_census(&graph, names, &kinds),
            domain_census(&whole, names, &kinds),
            "{what}"
        );
        for (at, concept) in (0..).zip(&held.concepts) {
            assert_eq!(graph.position_of(&concept.0), Some(at), "{what}");
            assert_eq!(
                capabilities_under(&graph, at),
                capabilities_under(&whole, at),
                "{what}"
            );
            if concept.1 == "domain" {
                assert_eq!(
                    realm_ledger(&graph, &index, at, 6),
                    realm_ledger(&whole, &whole_index, at, 6),
                    "{what}"
                );
            }
        }
        for project in held.concepts.iter().flat_map(|concept| &concept.2) {
            assert_eq!(
                project_metrics(&graph, project),
                project_metrics(&whole, project),
                "{what}"
            );
        }
        // A container the update does not name kept its rows.
        let updated: HashSet<Option<String>> = moved
            .into_iter()
            .map(|container| container.map(|at| held.concepts[at as usize].0.clone()))
            .collect();
        for (container, rows) in rows_by_container(&graph, &index, &held.concepts) {
            if !updated.contains(&container) {
                let kept = before.get(&container).map_or(&[][..], Vec::as_slice);
                assert_eq!(rows, kept, "{what}, under {container:?}");
            }
        }
    }
}

#[test]
fn the_lists_of_concepts_follow_every_change() {
    for (seed, language) in [(1, "ko"), (2, "en")] {
        follow_concepts(folder().graph, language, seed, BATCHES);
    }
}

#[derive(Deserialize)]
struct SmallGraph {
    input: HeldGraph,
}

/// A handful of concepts, where nearly every change makes or breaks a circle.
#[test]
fn circles_of_containment_are_followed() {
    let graphs: Vec<SmallGraph> = recorded("small-graphs");
    for (seed, small) in (0..).zip(graphs) {
        follow_concepts(small.input, "ko", seed, 12);
    }
}

/// Two siblings with one name stand in the order of the relations that place them, so stating one
/// again later in the folder moves its row.
#[test]
fn a_sibling_moves_when_another_relation_places_it() {
    let names = name_order("ko");
    let concept = |id, kind| Concept::<&str> {
        id,
        kind,
        name: "Orders",
        projects: &[],
    };
    let contains = |to| Relation {
        from: "all",
        to,
        kind: RelationKind::Contains,
    };
    let concepts = [
        concept("all", ConceptKind::Domain),
        concept("first", ConceptKind::Capability),
        concept("second", ConceptKind::Capability),
    ];
    let mut graph = ConceptGraph::new(concepts, [contains("first"), contains("second")]);
    let mut index = IndexTree::new(&graph, names);
    assert_eq!(index.rows_under(&graph, Some(0)), [1, 2]);
    let run = |position, removed, rows| Splice {
        position,
        removed,
        rows,
    };
    let restated = vec![run(0, 1, vec![]), run(2, 0, vec![contains("first")])];
    let touched = graph.update::<&str>(vec![], restated);
    assert_eq!(index.update(&graph, names, &touched), [Some(0)]);
    assert_eq!(index.rows_under(&graph, Some(0)), [2, 1]);
}

/// Changes a list of notes: some leave, some arrive, and one that stays may say something else.
fn changed_documents(
    draws: &mut Draws,
    held: &[HeldDocument],
    fresh: &mut usize,
) -> Vec<Splice<HeldDocument>> {
    let runs = drawn_runs(draws, held.len());
    let mut leaving: Vec<&HeldDocument> = runs
        .iter()
        .flat_map(|&(position, removed, _)| &held[position..position + removed])
        .collect();
    runs.into_iter()
        .map(|(position, removed, added)| {
            let rows = (0..added).map(|_| {
                let mut note = draws.pick(held).clone();
                note.2.clone_from(&draws.pick(held).2);
                note.7.clone_from(&draws.pick(held).7);
                note.0 = if leaving.is_empty() || draws.one_in(3) {
                    *fresh += 1;
                    let folder = draws.pick(&["", "wiki/", "organization/", "ontology/", "a/b/"]);
                    format!("{folder}new-{fresh}")
                } else {
                    let at = draws.below(leaving.len());
                    leaving.swap_remove(at).0.clone()
                };
                note.1 = format!("{}.md", note.0);
                note
            });
            Splice {
                position,
                removed,
                rows: rows.collect(),
            }
        })
        .collect()
}

#[test]
fn what_each_note_counts_as_and_the_notes_about_a_project_follow_every_change() {
    let folder = folder();
    let names = name_order("ko");
    let asked = RelatedTo {
        names: vec!["store".to_string(), "second".to_string()],
        title: Some("Order".to_string()),
    };
    let mut draws = Draws(3);
    let mut fresh = 0;
    let mut notes = folder.documents;
    let read = |notes: &[HeldDocument]| notes.iter().map(HeldDocument::frontmatter).collect();
    let read_notes: Vec<_> = read(&notes);
    let pairs = notes.iter().zip(&read_notes);
    let mut counted = FolderDocuments::new(pairs.clone().map(|(note, read)| note.row(read)));
    let mut related =
        RelatedDocuments::new(&asked, names, pairs.map(|(note, read)| note.row(read)));
    for batch in 0..BATCHES {
        let runs = changed_documents(&mut draws, &notes, &mut fresh);
        let read_runs: Vec<Vec<_>> = runs.iter().map(|run| read(&run.rows)).collect();
        let splices = || -> Vec<Splice<Document<'_, String>>> {
            let rows = runs.iter().zip(&read_runs);
            rows.map(|(run, read)| Splice {
                position: run.position,
                removed: run.removed,
                rows: run
                    .rows
                    .iter()
                    .zip(read)
                    .map(|(note, read)| note.row(read))
                    .collect(),
            })
            .collect()
        };
        let removed = runs
            .iter()
            .flat_map(|run| &notes[run.position..run.position + run.removed]);
        related.update(
            removed.map(|note| note.0.as_str()),
            splices().into_iter().flat_map(|run| run.rows),
        );
        counted.update(splices());
        notes = changed(&notes, &runs);

        let whole_read: Vec<_> = read(&notes);
        let rows = || {
            notes
                .iter()
                .zip(&whole_read)
                .map(|(note, read)| note.row(read))
        };
        let whole = FolderDocuments::new(rows());
        assert_eq!(counted.contents(), whole.contents(), "batch {batch}");
        assert_eq!(counted.collection_counts(), whole.collection_counts());
        for collection in [None, Some(Collection::Guides), Some(Collection::Ontology)] {
            let listed: Vec<u32> = counted.listed(collection).collect();
            assert_eq!(listed, whole.listed(collection).collect::<Vec<_>>());
            assert_eq!(
                counted.first_readable(collection),
                whole.first_readable(collection)
            );
        }
        let whole_related = RelatedDocuments::new(&asked, names, rows());
        assert_eq!(
            related.top(usize::MAX),
            whole_related.top(usize::MAX),
            "batch {batch}"
        );
    }
}

/// A folder's notes by address, each with its time and the name a row shows.
type Notes = BTreeMap<String, (i64, String)>;

#[derive(Debug, Clone, PartialEq)]
struct Row {
    path: String,
    name: String,
    /// The time of a note; `None` for a folder.
    modified_ms: Option<i64>,
}

impl Row {
    fn entry(&self) -> TreeEntry<'_> {
        TreeEntry {
            path: &self.path,
            name: &self.name,
            kind: match self.modified_ms {
                None => TreeEntryKind::Folder,
                Some(modified_ms) => TreeEntryKind::Note { modified_ms },
            },
        }
    }
}

/// Every folder's rows. A note beside a folder of its name is one row, keyed as both.
fn folder_rows(notes: &Notes) -> BTreeMap<String, Vec<Row>> {
    let mut paths: BTreeSet<&str> = BTreeSet::new();
    for address in notes.keys() {
        paths.insert(address);
        paths.extend(address.match_indices('/').map(|(at, _)| &address[..at]));
    }
    let mut folders: BTreeMap<String, Vec<Row>> = BTreeMap::new();
    for path in paths {
        let (above, own) = path.rsplit_once('/').unwrap_or(("", path));
        let note = notes.get(path);
        folders.entry(above.to_string()).or_default().push(Row {
            path: path.to_string(),
            name: note.map_or_else(|| own.to_string(), |note| note.1.clone()),
            modified_ms: note.map(|note| note.0),
        });
    }
    folders
}

/// The change between two lists as one run between their common ends.
fn run_between<'a>(before: &[Row], after: &'a [Row]) -> Vec<Splice<TreeEntry<'a>>> {
    let pairs = before.iter().zip(after);
    let start = pairs.take_while(|(left, right)| left == right).count();
    let ends = before[start..]
        .iter()
        .rev()
        .zip(after[start..].iter().rev());
    let end = ends.take_while(|(left, right)| left == right).count();
    let rows = after[start..after.len() - end]
        .iter()
        .map(Row::entry)
        .collect();
    vec![Splice {
        position: start,
        removed: before.len() - end - start,
        rows,
    }]
}

#[test]
fn the_tree_follows_every_change_in_every_order() {
    let names = name_order("ko");
    let mut orders = Vec::new();
    for sort in [TreeSort::Name, TreeSort::Recent] {
        for group in [TreeGroup::FoldersFirst, TreeGroup::NotesFirst] {
            orders.push(TreeOrder { group, sort });
        }
    }
    let shown_names: Vec<String> = folder().documents.into_iter().map(|note| note.2).collect();
    let mut draws = Draws(4);
    let segments = ["a", "b", "topic", "c"];
    let drawn_address = move |draws: &mut Draws| {
        let depth = 1 + draws.below(4);
        let path: Vec<&str> = (0..depth).map(|_| *draws.pick(&segments)).collect();
        path.join("/")
    };
    let drawn_note = |draws: &mut Draws| {
        let modified_ms = i64::try_from(draws.below(20)).expect("a small time");
        (modified_ms, draws.pick(&shown_names).clone())
    };
    let mut notes = Notes::new();
    for _ in 0..25 {
        notes.insert(drawn_address(&mut draws), drawn_note(&mut draws));
    }
    let mut folders = folder_rows(&notes);
    let whole = |order, folders: &BTreeMap<String, Vec<Row>>| {
        let rows = folders.iter();
        let rows = rows.map(|(path, rows)| (path.as_str(), rows.iter().map(Row::entry).collect()));
        DocumentTree::new(order, names, rows)
    };
    let mut trees: Vec<DocumentTree> = orders.iter().map(|&order| whole(order, &folders)).collect();
    for batch in 0..BATCHES {
        for _ in 0..=draws.below(5) {
            let held: Vec<String> = notes.keys().cloned().collect();
            if !held.is_empty() && draws.one_in(2) {
                let address = draws.pick(&held).clone();
                if draws.one_in(2) {
                    notes.remove(&address);
                } else {
                    notes.insert(address, drawn_note(&mut draws));
                }
            } else {
                notes.insert(drawn_address(&mut draws), drawn_note(&mut draws));
            }
        }
        let after = folder_rows(&notes);
        let paths: BTreeSet<&String> = folders.keys().chain(after.keys()).collect();
        for (tree, &order) in trees.iter_mut().zip(&orders) {
            let in_order = |tree: &DocumentTree, rows: &BTreeMap<String, Vec<Row>>, path: &str| {
                let shown = tree.shown(path).into_iter();
                let shown = shown.map(|at| rows[path][at as usize].path.clone());
                shown.collect::<Vec<_>>()
            };
            let before: HashMap<&String, Vec<String>> = folders
                .keys()
                .map(|path| (path, in_order(tree, &folders, path)))
                .collect();
            let mut changes = Vec::new();
            for path in &paths {
                let rows = |folders: &'_ BTreeMap<String, Vec<Row>>| {
                    folders.get(*path).cloned().unwrap_or_default()
                };
                let (held, next) = (
                    rows(&folders),
                    after.get(*path).map_or(&[][..], Vec::as_slice),
                );
                if held != next {
                    changes.push(FolderSplices {
                        folder: path,
                        splices: run_between(&held, next),
                    });
                }
            }
            let updated: HashSet<Arc<str>> = tree.update(changes).into_iter().collect();
            let whole = whole(order, &after);
            for path in &paths {
                let what = format!("batch {batch}, {order:?}, under {path:?}");
                assert_eq!(tree.shown(path), whole.shown(path), "{what}");
                if !updated.contains(path.as_str()) {
                    let rows = in_order(tree, &after, path);
                    assert_eq!(Some(&rows), before.get(path), "{what}, unnamed");
                }
            }
        }
        folders = after;
    }
}

const CODES: [&str; 5] = [
    "uncited-fact",
    "missing-field:title",
    "orphan-page",
    "bad-citation:3",
    "dangling-wikilink",
];

/// A wiki page with what its checks say now.
#[derive(Debug, Clone)]
struct JudgedPage {
    page: HeldWikiPage,
    agent: AgentFindings,
    doubt: Option<SourceDoubt>,
}

impl JudgedPage {
    fn row(&self) -> WikiPage<'_, String> {
        WikiPage {
            slug: &self.page.0,
            title: &self.page.1,
            compiled_at: self.page.2.as_deref(),
            sources: self.page.3,
            checks: &self.page.4,
            agent: self.agent,
            doubt: self.doubt,
        }
    }

    fn judge(&mut self, draws: &mut Draws) {
        self.agent = AgentFindings {
            disagreement: draws.one_in(8),
            superseded: draws.one_in(8),
            missing_link: draws.one_in(8),
        };
        self.doubt = *draws.pick(&[
            None,
            None,
            Some(SourceDoubt::Stale),
            Some(SourceDoubt::Unhashed),
        ]);
        let codes = (0..draws.below(3)).map(|_| (*draws.pick(&CODES)).to_string());
        self.page.4 = codes.collect();
    }
}

#[test]
fn the_wiki_index_follows_every_change_and_the_clock() {
    #[derive(Deserialize)]
    struct Pages {
        wiki: Vec<HeldWikiPage>,
    }
    #[derive(Deserialize)]
    struct Larger {
        input: Pages,
    }
    const HOUR_MS: i64 = 3_600_000;
    let names: NameOrder = name_order("ko");
    let pool = recorded::<Larger>("generated-2000").input.wiki;
    let mut draws = Draws(5);
    let mut now_ms = 1_790_000_000_000;
    // Around the size where a group stops being shown whole.
    let mut pages: BTreeMap<String, JudgedPage> = BTreeMap::new();
    for page in pool.iter().take(195) {
        let page = JudgedPage {
            page: page.clone(),
            agent: AgentFindings::default(),
            doubt: None,
        };
        pages.insert(page.page.0.clone(), page);
    }
    let clock = |now_ms| ReaderClock {
        now_ms,
        offset_minutes: &|_| 540,
    };
    let seen = |index: &WikiIndex| -> Vec<(WikiGroup, usize, Vec<WikiEntry>, Vec<WikiEntry>)> {
        let entries =
            |list: &[Arc<WikiEntry>]| list.iter().map(|entry| (**entry).clone()).collect();
        let groups = index.groups().into_iter().map(|view| {
            let whole = entries(index.group(view.group));
            (view.group.clone(), view.count, entries(view.shown), whole)
        });
        groups.collect()
    };
    let mut index = WikiIndex::new(names, clock(now_ms), pages.values().map(JudgedPage::row));
    for batch in 0..BATCHES {
        let before = seen(&index);
        now_ms += i64::try_from(draws.below(30)).expect("a few hours") * HOUR_MS;
        let mut removed = Vec::new();
        let mut saved = BTreeSet::new();
        for _ in 0..draws.below(6) {
            let held: Vec<String> = pages.keys().cloned().collect();
            let slug = draws.pick(&held).clone();
            match draws.below(3) {
                0 => {
                    pages.remove(&slug);
                    saved.remove(&slug);
                    removed.push(slug);
                }
                1 => {
                    let mut page = JudgedPage {
                        page: draws.pick(&pool).clone(),
                        agent: AgentFindings::default(),
                        doubt: None,
                    };
                    // Some dates lie a few days past the clock and are reached later.
                    let day = 21 + draws.below(9);
                    if draws.one_in(2) {
                        page.page.2 = Some(format!("2026-09-{day}T10:00:00Z"));
                    }
                    page.judge(&mut draws);
                    saved.insert(page.page.0.clone());
                    pages.insert(page.page.0.clone(), page);
                }
                _ => {
                    if let Some(page) = pages.get_mut(&slug) {
                        page.judge(&mut draws);
                        saved.insert(slug);
                    }
                }
            }
        }
        let updated = index.update(
            clock(now_ms),
            removed.iter().map(String::as_str),
            saved.iter().map(|slug| pages[slug].row()),
        );
        let whole = WikiIndex::new(names, clock(now_ms), pages.values().map(JudgedPage::row));
        let (ours, theirs) = (seen(&index), seen(&whole));
        assert_eq!(ours, theirs, "batch {batch}");
        for (group, _, _, rows) in ours {
            if !updated.contains(&group) {
                let kept = before.iter().find(|held| held.0 == group);
                assert_eq!(
                    Some(&rows),
                    kept.map(|held| &held.3),
                    "batch {batch}, {group:?}"
                );
            }
        }
    }
}

#[test]
fn the_counts_of_sources_and_their_table_follow_every_change() {
    let mut draws = Draws(6);
    let pool = folder().sources;
    let mut sources: BTreeMap<String, HeldSource> = pool
        .iter()
        .map(|source| (source.0.clone(), source.clone()))
        .collect();
    let mut groups = SourceGroups::new(sources.values().map(HeldSource::row));
    for batch in 0..BATCHES {
        let mut removed = Vec::new();
        let mut saved = BTreeSet::new();
        for _ in 0..draws.below(8) {
            let held: Vec<String> = sources.keys().cloned().collect();
            if !held.is_empty() && draws.one_in(3) {
                let path = draws.pick(&held).clone();
                sources.remove(&path);
                saved.remove(&path);
                removed.push(path);
                continue;
            }
            let mut source = draws.pick(&pool).clone();
            if draws.one_in(2) {
                let folder = draws.below(12);
                source.0 = format!("sources/Batch-{folder}/{}.{}", draws.below(3), source.1);
            }
            let state = draws.pick(&pool);
            (source.2, source.3, source.4) = (state.2.clone(), state.3, state.4);
            saved.insert(source.0.clone());
            sources.insert(source.0.clone(), source);
        }
        groups.update(
            removed.iter().map(String::as_str),
            saved.iter().map(|path| sources[path].row()),
        );
        let whole = SourceGroups::new(sources.values().map(HeldSource::row));
        assert_eq!(groups.shape(), whole.shape(), "batch {batch}");
        for grouping in [SourceGrouping::Folder, SourceGrouping::Type] {
            let sort = SourceSort {
                column: SourceSortColumn::Latest,
                is_descending: true,
            };
            let table = |groups| {
                let rows = source_table(groups, grouping, |_| false, sort, 20_804);
                rows.iter()
                    .map(|row| format!("{row:?}"))
                    .collect::<Vec<_>>()
            };
            assert_eq!(table(&groups), table(&whole), "batch {batch}");
        }
    }
}
