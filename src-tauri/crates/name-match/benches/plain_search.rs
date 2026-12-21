//! Acceptance 2 of `docs/specs/2026-12-21-search-narrowing.md`: with no filter active, the map's
//! palette replies as fast as before the filters came. Each query is typed keystroke by keystroke
//! over the Storefront sample's 125 concepts and over 5,000 made from them (each concept 40 times,
//! the copies numbered), and every keystroke asks what the app asks: today's search, and on the map
//! the same with the offered row (`palette`). Before timing, both are held to list the same rows in
//! the same order. Prints the median, p95 and largest keystroke in microseconds.
//!
//!   cargo bench -p name-match --bench plain_search

use std::io::Read;
use std::sync::Arc;
use std::time::Instant;

use name_match::SearchFilter;
use name_match::narrowing::{
    ChangedWindow, CreatedBy, FilterValue, GitMarks, Lists, NarrowedAsk, Narrowing, OfferWords,
    ReviewValue, SearchFacts,
};
use name_match::wire::{Answer, Ask, GraphSnapshot, NodeKind, PreparedSnapshot, answer};

const LIMIT: usize = 50;
const ROUNDS: usize = 5;
/// Thirty English queries over the sample's names and summaries, and three Hangul ones.
const QUERIES: [&str; 33] = [
    "payment",
    "order",
    "cart",
    "refund",
    "coupon",
    "stock",
    "shipping",
    "review",
    "account",
    "point",
    "policy",
    "element",
    "search",
    "catalog",
    "price",
    "return",
    "delivery",
    "member",
    "grade",
    "campaign",
    "notification",
    "inventory",
    "warehouse",
    "settlement",
    "tax",
    "wallet",
    "address",
    "support",
    "loyalty",
    "promotion",
    "\u{acb0}\u{c81c}",
    "\u{c8fc}\u{bb38}",
    "\u{3131}\u{3148}",
];

/// The sample's documents as `scripts/document-search/` recorded them: slug, path, title, other
/// names, summary, tags.
fn sample() -> Vec<(String, NodeKind, Vec<String>, String)> {
    let mut text = String::new();
    flate2::read::GzDecoder::new(
        &include_bytes!("../tests/recorded/documents-storefront-en.json.gz")[..],
    )
    .read_to_string(&mut text)
    .expect("the recorded sample reads");
    let recorded: serde_json::Value = serde_json::from_str(&text).expect("the sample is JSON");
    let mut concepts = Vec::new();
    let documents = recorded
        .get("documents")
        .and_then(serde_json::Value::as_array);
    for document in documents.into_iter().flatten() {
        let text = |at: usize| {
            document
                .get(at)
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default()
        };
        let slug = text(0);
        let (folder, name) = slug.split_once('/').unwrap_or(("project", slug));
        let kind = match folder {
            "domains" => NodeKind::Domain,
            "capabilities" => NodeKind::Capability,
            "elements" => NodeKind::Element,
            "project" => NodeKind::Project,
            _ => continue,
        };
        let others = document.get(3).and_then(serde_json::Value::as_array);
        let names = std::iter::once(text(2))
            .chain(
                others
                    .into_iter()
                    .flatten()
                    .filter_map(serde_json::Value::as_str),
            )
            .map(str::to_string)
            .collect();
        concepts.push((
            format!("{}:{name}", kind.as_str()),
            kind,
            names,
            text(4).to_string(),
        ));
    }
    concepts
}

/// The sample `copies` times; copy `n` past the first numbers each id and name with ` n`.
fn folder(copies: usize) -> PreparedSnapshot {
    let concepts = sample();
    let mut graph = GraphSnapshot {
        project_ids: vec!["storefront".into()],
        ..GraphSnapshot::default()
    };
    for copy in 0..copies {
        let suffix = if copy == 0 {
            String::new()
        } else {
            format!(" {copy}")
        };
        for (id, kind, names, summary) in &concepts {
            graph
                .node_ids
                .push(format!("{id}{}", suffix.replace(' ', "-")));
            graph.node_kinds.push(*kind);
            graph
                .node_names
                .push(names.iter().map(|name| format!("{name}{suffix}")).collect());
            graph.node_summaries.push(summary.clone());
            graph.node_projects.push(vec![0]);
        }
    }
    let count = graph.node_kinds.len();
    let domains: Vec<u32> = (0u32..)
        .zip(&graph.node_kinds)
        .filter(|(_, kind)| **kind == NodeKind::Domain)
        .map(|(position, _)| position)
        .collect();
    let empty = || Lists::new(vec![Vec::<u32>::new(); count]);
    PreparedSnapshot::new(&graph).with_facts(SearchFacts::new(
        Vec::new(),
        empty(),
        domains,
        empty(),
        empty(),
    ))
}

/// The names the page hands over in English (`messages/en/searchWidgets.json`), as the map sends
/// them with every keystroke.
fn shown() -> Arc<OfferWords> {
    let fixed = [
        (
            FilterValue::Review(ReviewValue::NeedsDecision),
            "Needs a decision",
        ),
        (
            FilterValue::Review(ReviewValue::ChangedAfter),
            "Changed after review",
        ),
        (FilterValue::Review(ReviewValue::Checked), "Checked"),
        (
            FilterValue::Review(ReviewValue::NotChecked),
            "Not checked yet",
        ),
        (
            FilterValue::Review(ReviewValue::CodeChanged),
            "Code changed",
        ),
        (FilterValue::CreatedBy(CreatedBy::Agent), "An agent"),
        (FilterValue::CreatedBy(CreatedBy::Person), "A person"),
        (FilterValue::CreatedBy(CreatedBy::Unknown), "Unknown"),
        (FilterValue::Changed(ChangedWindow::Day), "Last 1d"),
        (FilterValue::Changed(ChangedWindow::Week), "Last 7d"),
        (FilterValue::Changed(ChangedWindow::Month), "Last 30d"),
        (FilterValue::Kind(NodeKind::Domain), "Domain"),
        (FilterValue::Kind(NodeKind::Capability), "Capability"),
        (FilterValue::Kind(NodeKind::Element), "Element"),
    ];
    Arc::new(OfferWords::new(
        fixed.map(|(value, name)| (value, name.to_string())),
    ))
}

/// Today's search, as `open_vault_search` asks it without filters.
fn today(prepared: &PreparedSnapshot, query: &str) -> Vec<usize> {
    let ask = Ask::Search {
        query: query.into(),
        filter: SearchFilter::default(),
        limit: LIMIT,
    };
    match answer(prepared, &ask, || false) {
        Ok(Answer::Search(page)) => page.hits.iter().map(|hit| hit.node).collect(),
        _ => Vec::new(),
    }
}

/// The map's palette with no filter active: the same query, and the offered row asked.
fn palette(prepared: &PreparedSnapshot, words: &Arc<OfferWords>, query: &str) -> Vec<usize> {
    let ask = NarrowedAsk {
        query: query.into(),
        limit: LIMIT,
        filter: SearchFilter::default(),
        narrowing: Narrowing::default(),
        count: None,
        offer: Some(Arc::clone(words)),
        git: GitMarks::reading(),
    };
    prepared
        .narrowed(&ask, || false)
        .map(|page| page.page.hits.iter().map(|hit| hit.node).collect())
        .unwrap_or_default()
}

fn keystrokes() -> Vec<String> {
    QUERIES
        .iter()
        .flat_map(|query| {
            let characters: Vec<char> = query.chars().collect();
            (1..=characters.len())
                .map(move |typed| characters.iter().take(typed).collect::<String>())
        })
        .collect()
}

/// The nearest-rank quantile of sorted times.
fn quantile(sorted: &[f64], share: f64) -> f64 {
    let rank = ((share * sorted.len() as f64).ceil() as usize).clamp(1, sorted.len());
    sorted.get(rank - 1).copied().unwrap_or(0.0)
}

fn timed(keystrokes: &[String], mut search: impl FnMut(&str) -> Vec<usize>) -> [f64; 3] {
    for query in keystrokes {
        std::hint::black_box(search(query));
    }
    let mut times = Vec::with_capacity(keystrokes.len() * ROUNDS);
    for _ in 0..ROUNDS {
        for query in keystrokes {
            let started = Instant::now();
            std::hint::black_box(search(query));
            times.push(started.elapsed().as_secs_f64() * 1e6);
        }
    }
    times.sort_by(f64::total_cmp);
    [
        quantile(&times, 0.5),
        quantile(&times, 0.95),
        times.last().copied().unwrap_or(0.0),
    ]
}

fn main() {
    let keystrokes = keystrokes();
    let words = shown();
    for copies in [1, 40] {
        let prepared = folder(copies);
        for query in &keystrokes {
            assert_eq!(
                today(&prepared, query),
                palette(&prepared, &words, query),
                "{query}: the palette lists other rows than today's search"
            );
        }
        let [median, p95, most] = timed(&keystrokes, |query| today(&prepared, query));
        println!(
            "today   {:>5} concepts, {} keystrokes x {ROUNDS}: median {median:.1} us, p95 {p95:.1} us, max {most:.1} us",
            prepared.concept_count(),
            keystrokes.len()
        );
        let [median, p95, most] = timed(&keystrokes, |query| palette(&prepared, &words, query));
        println!(
            "palette {:>5} concepts, {} keystrokes x {ROUNDS}: median {median:.1} us, p95 {p95:.1} us, max {most:.1} us",
            prepared.concept_count(),
            keystrokes.len()
        );
    }
}
