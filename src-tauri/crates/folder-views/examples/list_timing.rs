//! Times every list over an input `scripts/folder-views/write-timing-input.mjs` wrote: made whole, and
//! the wiki index following one saved page. Each number is the median of eleven runs.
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
    AgentFindings, Collection, ConceptKind, DocumentTree, FolderDocuments, IndexTree, ReaderClock,
    RelatedTo, SourceGrouping, SourceGroups, SourceSort, SourceSortColumn, TreeGroup, TreeOrder,
    TreeSort, WikiIndex, WikiPage, domain_census, map_census, nearest_domains, project_metrics,
    realm_ledger, related_documents, source_table, tag_index,
};
use serde::Deserialize;
use support::{HeldFolder, HeldSource, korean};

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
    let graph = held.graph(LANGUAGE);
    timed("index tree", |_| {
        let index = IndexTree::new(&graph, names);
        let rows = index.rows();
        (index, rows)
    });
    let index = IndexTree::new(&graph, names);
    let kinds = [ConceptKind::Domain];
    timed("domain census", |_| domain_census(&graph, names, &kinds));
    timed("map census", |_| map_census(&graph));
    timed("degrees", |_| graph.degrees());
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
    let asked = RelatedTo {
        names: vec!["store".to_string(), "second".to_string()],
        title: Some("Order".to_string()),
    };
    timed("related notes", |_| {
        related_documents(&asked, names, rows())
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
    let groups = SourceGroups::new(sources());
    let sort = SourceSort {
        column: SourceSortColumn::Waiting,
        is_descending: true,
    };
    timed("sources table", |_| {
        source_table(&groups, SourceGrouping::Folder, |_| false, sort, 20_804).len()
    });
}
