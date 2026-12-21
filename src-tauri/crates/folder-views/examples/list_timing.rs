//! Times every list over an input `scripts/folder-views/write-timing-input.mjs` wrote: made whole, and
//! following one saved note. Each number is the median of eleven runs.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    clippy::indexing_slicing,
    clippy::print_stdout,
    reason = "a program a person runs on a file they name"
)]

#[path = "../tests/support/mod.rs"]
mod support;

use std::fs::File;
use std::hint::black_box;
use std::io::BufReader;
use std::time::{Duration, Instant};

use folder_views::{
    AgentFindings, Collection, ConceptKind, DocumentTree, FolderDocuments, FolderSplices,
    IndexTree, ReaderClock, RelatedDocuments, RelatedTo, SourceGrouping, SourceGroups, SourceSort,
    SourceSortColumn, Splice, TreeEntryKind, TreeGroup, TreeOrder, TreeSort, WikiIndex, WikiPage,
    degrees, domain_census, map_census, nearest_domains, project_metrics, realm_ledger,
    source_table, tag_index,
};
use serde::Deserialize;
use support::{HeldFolder, HeldRelation, HeldSource, korean};

const ROUNDS: usize = 11;
const LANGUAGE: &str = "ko";

#[derive(Deserialize)]
struct Input {
    input: HeldFolder,
}

fn report(name: &str, mut times: Vec<Duration>) {
    times.sort_unstable();
    let median = times[times.len() / 2].as_secs_f64() * 1000.0;
    println!("{name:<44} {median:>10.3} ms");
}

/// Times `run`; what it answers is dropped outside the clock.
fn timed<Answer>(name: &str, mut run: impl FnMut(usize) -> Answer) {
    let times = (0..ROUNDS).map(|round| {
        let start = Instant::now();
        let answer = black_box(run(round));
        let taken = start.elapsed();
        drop(answer);
        taken
    });
    report(name, times.collect());
}

fn one_row<Row>(position: usize, row: Row) -> Vec<Splice<Row>> {
    vec![Splice {
        position,
        removed: 1,
        rows: vec![row],
    }]
}

fn main() {
    let path = std::env::args().nth(1).expect("the input file");
    let file = BufReader::new(File::open(path).expect("the input file opens"));
    let Input { input } =
        serde_json::from_reader(file).expect("an input write-timing-input.mjs wrote");
    let names = folder_views::NameOrder::new(korean::compare, korean::sort_key);
    concepts(&input, names);
    documents(&input, names);
    library(&input, names);
}

fn concepts(input: &HeldFolder, names: folder_views::NameOrder) {
    let held = &input.graph;
    println!(
        "{} notes, {} concepts, {} relations",
        input.documents.len(),
        held.concepts.len(),
        held.relations.len()
    );
    timed("concepts and relations as numbers", |_| {
        held.graph(LANGUAGE)
    });
    let mut graph = held.graph(LANGUAGE);
    timed("index tree", |_| {
        let index = IndexTree::new(&graph, names);
        let rows = index.rows(&graph);
        (index, rows)
    });
    let mut index = IndexTree::new(&graph, names);
    // A saved concept: its name changes, and one of its relations is stated again.
    let mut following = [Vec::new(), Vec::new(), Vec::new()];
    for round in 0..ROUNDS {
        let at = (round * 977) % held.concepts.len();
        let name = format!("{} {round}", held.concepts[at].name(LANGUAGE));
        let mut concept = held.concepts[at].row(LANGUAGE);
        concept.name = &name;
        let relation = held.relations.get(at).map(HeldRelation::row);
        let relations = relation.map_or_else(Vec::new, |relation| one_row(at, relation));
        let start = Instant::now();
        let touched = graph.update(one_row(at, concept), relations);
        let numbered = Instant::now();
        black_box(index.update(&graph, names, &touched));
        let placed = Instant::now();
        black_box(index.rows(&graph));
        following[0].push(numbered - start);
        following[1].push(placed - numbered);
        following[2].push(placed.elapsed());
    }
    let [numbers, tree, rows] = following;
    report("  the numbers follow one concept", numbers);
    report("  the index tree follows it", tree);
    report("  reading every row of the index", rows);
    let kinds = [ConceptKind::Domain];
    timed("domain census", |_| domain_census(&graph, names, &kinds));
    timed("map census", |_| map_census(&graph));
    timed("degrees", |_| degrees(&graph));
    timed("nearest domain of every concept", |_| {
        nearest_domains(&graph)
    });
    timed("metrics of one project", |_| {
        project_metrics(&graph, "store")
    });
    let domain = held
        .concepts
        .iter()
        .position(|concept| concept.1 == "domain");
    let domain = domain.and_then(|at| u32::try_from(at).ok()).unwrap_or(0);
    timed("ledger of one domain", |_| {
        realm_ledger(&graph, &index, domain, 6)
    });
}

fn documents(input: &HeldFolder, names: folder_views::NameOrder) {
    let read = input.frontmatters();
    let rows = || {
        input
            .documents
            .iter()
            .zip(&read)
            .map(|(note, read)| note.row(read))
    };
    let saved = |round: usize| {
        let at = (round * 977) % input.documents.len();
        (at, input.documents[at].row(&read[at]))
    };
    let asked = RelatedTo {
        names: vec!["store".to_string(), "second".to_string()],
        title: Some("Order".to_string()),
    };
    timed("related notes", |_| {
        RelatedDocuments::new(&asked, names, rows())
    });
    let mut related = RelatedDocuments::new(&asked, names, rows());
    timed("  one note saved", |round| {
        related.update([], [saved(round).1]);
    });
    let lists = |folder: &FolderDocuments| {
        let guides: Vec<u32> = folder.listed(Some(Collection::Guides)).collect();
        let ontology: Vec<u32> = folder.listed(Some(Collection::Ontology)).collect();
        (folder.contents(), guides, ontology)
    };
    timed("folder contents and collections", |_| {
        let folder = FolderDocuments::new(rows());
        let lists = lists(&folder);
        (folder, lists)
    });
    let mut folder = FolderDocuments::new(rows());
    timed("  one note saved", |round| {
        let (at, note) = saved(round);
        folder.update(one_row(at, note));
        folder.contents()
    });
    timed("tags of every note", |_| {
        tag_index((0..).zip(input.documents.iter().map(|note| note.4.as_slice())))
    });
    let order = TreeOrder {
        group: TreeGroup::FoldersFirst,
        sort: TreeSort::Recent,
    };
    let entries = input.tree(&read, LANGUAGE);
    timed("documents tree, newest first", |_| {
        DocumentTree::new(order, names, entries.iter().cloned())
    });
    let mut tree = DocumentTree::new(order, names, entries.iter().cloned());
    let notes: Vec<_> = entries
        .iter()
        .flat_map(|(folder, rows)| {
            let notes = rows.iter().enumerate();
            let notes = notes.filter(|(_, row)| row.kind != TreeEntryKind::Folder);
            notes.map(move |(at, row)| (*folder, at, *row))
        })
        .collect();
    timed("  one note saved", |round| {
        let (folder, at, mut row) = notes[(round * 977) % notes.len()];
        row.kind = TreeEntryKind::Note {
            modified_ms: input.now + i64::try_from(round).unwrap_or(0),
        };
        tree.update(vec![FolderSplices {
            folder,
            splices: one_row(at, row),
        }])
    });
}

fn library(input: &HeldFolder, names: folder_views::NameOrder) {
    println!(
        "{} wiki pages, {} sources",
        input.wiki.len(),
        input.sources.len()
    );
    let pages = || {
        input.wiki.iter().map(|page| WikiPage {
            slug: &page.0,
            title: &page.1,
            compiled_at: page.2.as_deref(),
            sources: page.3,
            checks: &page.4,
            agent: AgentFindings::default(),
            doubt: None,
        })
    };
    let clock = ReaderClock {
        now_ms: input.now,
        offset_minutes: &|_| 540,
    };
    timed("wiki index", |_| {
        let index = WikiIndex::new(names, clock, pages());
        black_box(index.groups().len());
        index
    });
    let mut index = WikiIndex::new(names, clock, pages());
    let saved: Vec<String> = (0..ROUNDS).map(|round| format!("Saved {round}")).collect();
    timed("  one page saved", |round| {
        let page = pages().nth(round).map(|page| WikiPage {
            title: &saved[round],
            ..page
        });
        index.update(clock, [], page);
        index.groups().len()
    });
    let sources = || input.sources.iter().map(HeldSource::row);
    timed("source groups", |_| SourceGroups::new(sources()));
    let mut groups = SourceGroups::new(sources());
    timed("  one source changed", |round| {
        let other = input.sources[(round * 31) % input.sources.len()].row();
        let row = input.sources[round].row();
        groups.update(
            [],
            [folder_views::SourceRow {
                state: other.state,
                ..row
            }],
        );
    });
    let sort = SourceSort {
        column: SourceSortColumn::Waiting,
        is_descending: true,
    };
    timed("sources table", |_| {
        source_table(&groups, SourceGrouping::Folder, |_| false, sort, 20_804).len()
    });
}
