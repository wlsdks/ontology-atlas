use std::collections::HashMap;

use answer_format::number::of_count;

use super::super::{Ask, GraphSnapshot, NameList, NodeKind, answer, decode_snapshot};
use super::*;
use crate::{SearchFilter, SearchProject};

fn count(body: &mut Vec<u8>, count: usize) {
    body.extend(u32::try_from(count).unwrap().to_le_bytes());
}

fn text(body: &mut Vec<u8>, text: &str) {
    count(body, text.len());
    body.extend(text.as_bytes());
}

fn texts(body: &mut Vec<u8>, list: &[String]) {
    count(body, list.len());
    for item in list {
        text(body, item);
    }
}

fn project_row(project: &SearchProject) -> Vec<u8> {
    let mut row = Vec::new();
    text(&mut row, &project.slug);
    text(&mut row, &project.name);
    for optional in [&project.name_en, &project.description, &project.category] {
        text(&mut row, optional.as_deref().unwrap_or_default());
    }
    for list in [&project.display_names, &project.tags, &project.stack] {
        texts(&mut row, list);
    }
    row.extend(project.updated_at_ms.unwrap_or(f64::NAN).to_le_bytes());
    row.push(u8::from(project.is_hub));
    row
}

/// What the page keeps of the revision Rust holds: its rows as a change writes them, and the project
/// ids sent so far, which only a whole body starts again.
#[derive(Default)]
struct Sent {
    ids: Vec<String>,
    rows: [Vec<Vec<u8>>; 3],
}

impl Sent {
    fn whole(graph: &GraphSnapshot) -> Self {
        let mut sent = Self {
            ids: graph.project_ids.clone(),
            rows: Default::default(),
        };
        sent.rows = sent.rows_of(graph).0;
        sent
    }

    /// The rows of `graph`, and the project ids it needs beyond those sent.
    fn rows_of(&self, graph: &GraphSnapshot) -> ([Vec<Vec<u8>>; 3], Vec<String>) {
        let mut ids = self.ids.clone();
        let concepts = (0..graph.node_count())
            .map(|at| {
                let mut row = vec![graph.node_kinds[at] as u8];
                text(&mut row, &graph.node_ids[at]);
                texts(&mut row, &graph.node_names[at]);
                text(&mut row, &graph.node_summaries[at]);
                count(&mut row, graph.node_projects[at].len());
                for &project in &graph.node_projects[at] {
                    let id = &graph.project_ids[project as usize];
                    let position = ids.iter().position(|held| held == id).unwrap_or_else(|| {
                        ids.push(id.clone());
                        ids.len() - 1
                    });
                    count(&mut row, position);
                }
                row
            })
            .collect();
        let documents = (0..graph.document_count())
            .map(|at| {
                let mut row = vec![graph.document_kinds[at] as u8];
                text(&mut row, &graph.document_slugs[at]);
                text(&mut row, &graph.document_paths[at]);
                texts(&mut row, &graph.document_names[at]);
                text(&mut row, &graph.document_summaries[at]);
                texts(&mut row, &graph.document_tags[at]);
                row
            })
            .collect();
        let projects = graph.projects.iter().map(project_row).collect();
        let added = ids.split_off(self.ids.len());
        ([concepts, documents, projects], added)
    }

    /// The change from what was sent to `graph`.
    fn change_to(&mut self, graph: &GraphSnapshot) -> Vec<u8> {
        let (rows, added_ids) = self.rows_of(graph);
        let mut body = head();
        count(&mut body, added_ids.len());
        let mut arriving = Vec::new();
        for (held, next) in self.rows.iter().zip(&rows) {
            let splices = splices_between(held, next);
            count(&mut body, splices.len());
            for (position, removed, added) in splices {
                count(&mut body, position);
                count(&mut body, removed);
                count(&mut body, added.len());
                arriving.extend(next[added].concat());
            }
        }
        for id in &added_ids {
            text(&mut body, id);
        }
        body.extend(arriving);
        self.ids.extend(added_ids);
        self.rows = rows;
        body
    }
}

fn head() -> Vec<u8> {
    let mut body = vec![SNAPSHOT_CHANGE_VERSION];
    count(&mut body, 7);
    count(&mut body, 3);
    body
}

/// Where each row of `next` that `held` still has, in order, keeps its place: everything between two
/// such rows is one splice.
fn splices_between(
    held: &[Vec<u8>],
    next: &[Vec<u8>],
) -> Vec<(usize, usize, std::ops::Range<usize>)> {
    let mut splices = Vec::new();
    let (mut from_held, mut from_next) = (0, 0);
    for (at, row) in next.iter().enumerate() {
        let Some(kept) = held[from_held..].iter().position(|held| held == row) else {
            continue;
        };
        let kept = from_held + kept;
        if kept > from_held || at > from_next {
            splices.push((from_held, kept - from_held, from_next..at));
        }
        (from_held, from_next) = (kept + 1, at + 1);
    }
    if from_held < held.len() || from_next < next.len() {
        splices.push((from_held, held.len() - from_held, from_next..next.len()));
    }
    splices
}

fn whole_body(graph: &GraphSnapshot) -> Vec<u8> {
    let sent = Sent::whole(graph);
    let mut body = vec![SNAPSHOT_FORMAT_VERSION];
    count(&mut body, 7);
    for length in [
        graph.node_count(),
        graph.project_ids.len(),
        graph.document_count(),
        graph.projects.len(),
    ] {
        count(&mut body, length);
    }
    body.extend(graph.node_kinds.iter().map(|&kind| kind as u8));
    body.extend(graph.document_kinds.iter().map(|&kind| kind as u8));
    for id in &graph.project_ids {
        text(&mut body, id);
    }
    let [concepts, documents, projects] = &sent.rows;
    for row in concepts.iter().chain(documents) {
        body.extend(&row[1..]);
    }
    body.extend(projects.concat());
    body
}

/// A linear congruential generator, so a failure names the step that repeats it.
struct Dice(u64);

impl Dice {
    fn below(&mut self, limit: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        usize::try_from(self.0 >> 33).unwrap() % limit.max(1)
    }
}

/// "ledger", "jumun" (order), "jeongsan" (settlement), "order", "flow", "shop".
const WORDS: [&str; 6] = [
    "Ledger",
    "\u{c8fc}\u{bb38}",
    "\u{c815}\u{c0b0}",
    "Order",
    "flow",
    "Shop",
];

fn name(dice: &mut Dice) -> String {
    let words = [WORDS[dice.below(6)], WORDS[dice.below(6)]];
    format!("{} {}", words.join(" "), dice.below(40))
}

fn add_concept(graph: &mut GraphSnapshot, at: usize, serial: usize, dice: &mut Dice) {
    graph.node_ids.insert(at, format!("capability:c{serial}"));
    graph
        .node_kinds
        .insert(at, NodeKind::ALL[dice.below(NodeKind::ALL.len())]);
    graph.node_names.insert(at, vec![name(dice), name(dice)]);
    graph.node_summaries.insert(at, name(dice));
    let members =
        (0..u32::try_from(graph.project_ids.len()).unwrap()).filter(|_| dice.below(3) == 0);
    graph.node_projects.insert(at, members.collect());
}

fn add_document(graph: &mut GraphSnapshot, at: usize, serial: usize, dice: &mut Dice) {
    graph
        .document_kinds
        .insert(at, NodeKind::ALL[dice.below(NodeKind::ALL.len())]);
    graph.document_slugs.insert(at, format!("notes/d{serial}"));
    graph
        .document_paths
        .insert(at, format!("notes/d{serial}.md"));
    graph
        .document_names
        .insert(at, vec![name(dice), name(dice)]);
    graph.document_summaries.insert(at, name(dice));
    graph.document_tags.insert(at, vec![name(dice)]);
}

fn made_project(serial: usize, dice: &mut Dice) -> SearchProject {
    SearchProject {
        slug: format!("p{serial}"),
        name: name(dice),
        name_en: (dice.below(2) == 0).then(|| name(dice)),
        display_names: vec![name(dice)],
        description: (dice.below(2) == 0).then(|| name(dice)),
        tags: vec![name(dice)],
        stack: Vec::new(),
        category: None,
        updated_at_ms: (dice.below(3) > 0).then(|| of_count(dice.below(5))),
        is_hub: dice.below(2) == 0,
    }
}

fn move_item<T>(items: &mut Vec<T>, from: usize, to: usize) {
    let item = items.remove(from);
    items.insert(to, item);
}

/// One edit of a folder, or the language switched, which renames every concept.
fn edit(graph: &mut GraphSnapshot, serial: usize, dice: &mut Dice) {
    let (nodes, documents) = (graph.node_count(), graph.document_count());
    let (node, document) = (dice.below(nodes), dice.below(documents));
    match dice.below(18) {
        0 | 1 => graph.node_names[node][0] = name(dice),
        2 => graph.node_summaries[node] = name(dice),
        3 => graph.node_kinds[node] = NodeKind::ALL[dice.below(8)],
        4 => add_concept(graph, node, serial, dice),
        5 if nodes > 5 => {
            graph.node_ids.remove(node);
            graph.node_kinds.remove(node);
            graph.node_names.remove(node);
            graph.node_summaries.remove(node);
            graph.node_projects.remove(node);
        }
        6 => {
            let to = dice.below(nodes);
            move_item(&mut graph.node_ids, node, to);
            move_item(&mut graph.node_kinds, node, to);
            move_item(&mut graph.node_names, node, to);
            move_item(&mut graph.node_summaries, node, to);
            move_item(&mut graph.node_projects, node, to);
        }
        // A whole body lists the ids as it meets them, so their order moves with the concepts.
        7 => {
            let held = graph.project_ids.clone();
            graph.project_ids.reverse();
            graph.project_ids.push(format!("extra{serial}"));
            let position: HashMap<&String, u32> =
                graph.project_ids.iter().zip(0..).collect::<HashMap<_, _>>();
            for members in &mut graph.node_projects {
                for member in members.iter_mut() {
                    *member = position[&held[*member as usize]];
                }
            }
            let added = u32::try_from(graph.project_ids.len() - 1).unwrap();
            graph.node_projects[node].push(added);
        }
        8 => graph.node_projects[node].clear(),
        9 => {
            for names in &mut graph.node_names {
                names.reverse();
            }
        }
        10 => graph.document_names[document][0] = name(dice),
        16 => graph.document_tags[document].push(name(dice)),
        11 => add_document(graph, document, serial, dice),
        12 if documents > 5 => {
            graph.document_kinds.remove(document);
            graph.document_slugs.remove(document);
            graph.document_paths.remove(document);
            graph.document_names.remove(document);
            graph.document_summaries.remove(document);
            graph.document_tags.remove(document);
        }
        13 => graph.document_kinds[document] = NodeKind::ALL[dice.below(8)],
        14 => {
            let at = dice.below(graph.projects.len() + 1);
            graph.projects.insert(at, made_project(serial, dice));
        }
        15 if graph.projects.len() > 2 => {
            let at = dice.below(graph.projects.len());
            graph.projects.remove(at);
        }
        _ => {
            let at = dice.below(graph.projects.len());
            graph.projects[at] = made_project(serial, dice);
            graph.projects.reverse();
        }
    }
}

fn folder(dice: &mut Dice) -> GraphSnapshot {
    let mut graph = GraphSnapshot {
        project_ids: vec!["shop".into(), "ledger".into()],
        ..GraphSnapshot::default()
    };
    for serial in 0..40 {
        add_concept(&mut graph, serial, serial, dice);
        add_document(&mut graph, serial, serial, dice);
    }
    for serial in 0..6 {
        let project = made_project(serial, dice);
        graph.projects.push(project);
    }
    graph
}

/// Every command's question, over every filter a screen sends.
fn questions() -> Vec<Ask> {
    let mut asks = Vec::new();
    for query in [
        "",
        "order",
        "ledger 1",
        "c1",
        "notes/d2",
        "\u{c815}",
        "\u{3148}\u{3145}",
    ] {
        for (kinds, projects) in [("", ""), ("capability", ""), ("", "ledger"), ("", "extra7")] {
            let some = |text: &str| {
                (!text.is_empty())
                    .then(|| text.to_string())
                    .into_iter()
                    .collect()
            };
            asks.push(Ask::Search {
                query: query.into(),
                filter: SearchFilter {
                    kinds: some(kinds),
                    project_ids: some(projects),
                },
                limit: 20,
            });
        }
        for list in [NameList::Concepts, NameList::Documents] {
            asks.push(Ask::NameFilter {
                list,
                query: query.into(),
            });
            for kind in NodeKind::ALL {
                asks.push(Ask::SimilarTitle {
                    list,
                    title: "Order flow 3".into(),
                    kind,
                });
            }
        }
        for is_hub in [None, Some(true), Some(false)] {
            asks.push(Ask::Projects {
                query: query.into(),
                is_hub,
                limit: 20,
            });
        }
    }
    asks
}

fn prepared(graph: &GraphSnapshot) -> PreparedSnapshot {
    PreparedSnapshot::new(&decode_snapshot(&whole_body(graph)).unwrap().snapshot)
}

/// Answers as text: a change and a whole body must agree on every row, score and total.
fn answers(revision: &PreparedSnapshot, asks: &[Ask]) -> Vec<String> {
    asks.iter()
        .map(|ask| format!("{ask:?} -> {:?}", answer(revision, ask, || false)))
        .collect()
}

#[test]
fn two_hundred_random_changes_answer_every_question_as_a_whole_body_does() {
    let asks = questions();
    for seed in [3, 17, 2026] {
        let mut dice = Dice(seed);
        let mut graph = folder(&mut dice);
        let mut revision = prepared(&graph);
        let mut sent = Sent::whole(&graph);
        let mut answered = 0;
        for step in 0..200 {
            // Several edits may arrive in one batch.
            for part in 0..=dice.below(3) {
                edit(&mut graph, 100 + 10 * step + part, &mut dice);
            }
            revision = revision.changed(&sent.change_to(&graph)).unwrap();
            let whole = prepared(&graph);
            let found = answers(&revision, &asks);
            answered += found.iter().filter(|found| found.contains("score")).count();
            assert_eq!(found, answers(&whole, &asks), "seed {seed}, step {step}");
            // The same rows take the same bytes; only project ids nothing names any more differ.
            assert_eq!(revision.size.concepts, whole.size.concepts);
            assert_eq!(revision.size.documents, whole.size.documents);
            assert_eq!(revision.size.projects, whole.size.projects);
            assert_eq!(whole.size.bytes, whole_body(&graph).len());
        }
        assert!(
            answered > 1_000,
            "only {answered} questions matched anything"
        );
    }
}

#[test]
fn one_renamed_concept_prepares_one_concept() {
    let mut graph = folder(&mut Dice(1));
    let base = prepared(&graph);
    let mut sent = Sent::whole(&graph);
    graph.node_names[20][0] = "Settlement".into();
    let next = base.changed(&sent.change_to(&graph)).unwrap();
    assert_eq!(next.concepts.prepared_since(&base.concepts), 1);
    assert_eq!(prepared(&graph).concepts.prepared_since(&base.concepts), 40);
}

/// A change of one concept, one document and one project, with a new project id.
fn small_change() -> (PreparedSnapshot, Vec<u8>) {
    let mut graph = folder(&mut Dice(5));
    let base = prepared(&graph);
    let mut sent = Sent::whole(&graph);
    graph.project_ids.push("new".into());
    graph.node_projects[3] = vec![2];
    graph.document_names[4][0] = "Renamed".into();
    graph.projects[2].name = "Renamed".into();
    let change = sent.change_to(&graph);
    assert!(base.changed(&change).is_ok());
    (base, change)
}

#[test]
fn a_cut_or_overlong_change_is_refused_and_the_old_revision_still_answers() {
    let (base, change) = small_change();
    let asks = questions();
    let before = answers(&base, &asks);
    for length in 0..change.len() {
        assert_eq!(
            base.changed(&change[..length]).err(),
            Some(SnapshotMalformed),
            "a change cut at {length} bytes was taken"
        );
    }
    let mut overlong = change;
    overlong.push(0);
    assert_eq!(base.changed(&overlong).err(), Some(SnapshotMalformed));
    assert_eq!(answers(&base, &asks), before);
}

/// Every four bytes of the change replaced in turn: whatever a forged count, position or length
/// says, the change is read to its exact end or refused, and nothing panics.
#[test]
fn no_forged_number_panics() {
    let (base, change) = small_change();
    for at in 0..change.len() - 3 {
        for forged in [0, 1, 39, 40, 41, 0x7fff_ffff, u32::MAX - 1, u32::MAX] {
            let mut body = change.clone();
            body[at..at + 4].copy_from_slice(&forged.to_le_bytes());
            if let Ok(next) = base.changed(&body) {
                assert!(next.size.bytes <= SNAPSHOT_BYTES_MAX);
            }
        }
    }
}

/// `concepts`, `documents` and `projects` as position, removed, added; then `rest` as it is.
fn change_of(id_count: u32, lists: [&[(u32, u32, u32)]; 3], rest: &[u8]) -> Vec<u8> {
    let mut body = head();
    body.extend(id_count.to_le_bytes());
    for splices in lists {
        count(&mut body, splices.len());
        for (position, removed, added) in splices {
            for number in [position, removed, added] {
                body.extend(number.to_le_bytes());
            }
        }
    }
    body.extend(rest);
    body
}

#[test]
fn a_splice_that_overlaps_runs_past_the_list_or_does_nothing_is_refused() {
    let base = prepared(&folder(&mut Dice(5)));
    let of_concepts = |splices: &[(u32, u32, u32)]| {
        base.changed(&change_of(0, [splices, &[], &[]], &[]))
            .map(|next| next.concept_count())
    };
    assert_eq!(of_concepts(&[(0, 1, 0), (1, 1, 0), (39, 1, 0)]), Ok(37));
    assert_eq!(of_concepts(&[(0, 40, 0)]), Ok(0));
    for refused in [
        &[(0, 2, 0), (1, 1, 0)][..],
        &[(5, 1, 0), (2, 1, 0)],
        &[(40, 1, 0)],
        &[(41, 0, 1)],
        &[(0, 41, 0)],
        &[(u32::MAX, u32::MAX, 0)],
        &[(3, 0, 0)],
    ] {
        assert_eq!(of_concepts(refused), Err(SnapshotMalformed), "{refused:?}");
    }
}

#[test]
fn a_concept_in_a_project_the_revision_does_not_hold_is_refused() {
    let mut graph = folder(&mut Dice(5));
    graph.node_projects[0] = vec![0, 1];
    let base = prepared(&graph);
    let in_project = |project: usize| {
        let mut row = vec![NodeKind::Domain as u8];
        text(&mut row, "domain:a");
        texts(&mut row, &["A".to_string()]);
        text(&mut row, "");
        count(&mut row, 1);
        count(&mut row, project);
        base.changed(&change_of(0, [&[(0, 1, 1)], &[], &[]], &row))
            .err()
    };
    assert_eq!(in_project(1), None);
    assert_eq!(in_project(2), Some(SnapshotMalformed));
}

/// `documents` empty documents and `bytes` more in one concept's summary.
fn filled(documents: usize, bytes: usize) -> PreparedSnapshot {
    let graph = GraphSnapshot {
        node_ids: vec!["domain:a".into()],
        node_kinds: vec![NodeKind::Domain],
        node_names: vec![Vec::new()],
        node_summaries: vec!["a".repeat(bytes)],
        node_projects: vec![Vec::new()],
        document_kinds: vec![NodeKind::Document; documents],
        document_slugs: vec![String::new(); documents],
        document_paths: vec![String::new(); documents],
        document_names: vec![Vec::new(); documents],
        document_summaries: vec![String::new(); documents],
        document_tags: vec![Vec::new(); documents],
        ..GraphSnapshot::default()
    };
    PreparedSnapshot::new(&graph)
}

#[test]
fn changes_never_grow_a_revision_past_the_caps_of_one_body() {
    // Entries: one document fits, then none, until one leaves.
    let document = [NodeKind::Document as u8; 1]
        .into_iter()
        .chain([0; 20])
        .collect::<Vec<u8>>();
    let mut full = filled(SNAPSHOT_ENTRIES_MAX - 2, 0);
    full = full
        .changed(&change_of(0, [&[], &[(0, 0, 1)], &[]], &document))
        .unwrap();
    assert_eq!(full.document_count(), SNAPSHOT_ENTRIES_MAX - 1);
    let one_more = change_of(0, [&[], &[(0, 0, 1)], &[]], &document);
    assert_eq!(full.changed(&one_more).err(), Some(SnapshotMalformed));
    let replaced = change_of(0, [&[], &[(0, 1, 1)], &[]], &document);
    assert!(full.changed(&replaced).is_ok());

    // Bytes: what a revision holds and what arrives are counted together.
    let heavy = filled(0, SNAPSHOT_BYTES_MAX - 1000);
    let mut summary = vec![NodeKind::Domain as u8];
    text(&mut summary, "domain:b");
    count(&mut summary, 0);
    text(&mut summary, &"b".repeat(2000));
    count(&mut summary, 0);
    let added = change_of(0, [&[(1, 0, 1)], &[], &[]], &summary);
    assert_eq!(heavy.changed(&added).err(), Some(SnapshotMalformed));
    let swapped = change_of(0, [&[(0, 1, 1)], &[], &[]], &summary);
    assert!(heavy.changed(&swapped).is_ok());

    // Strings: the project ids a chain of changes leaves behind count too.
    let mut piled = filled(0, 0);
    let ids = u32::try_from(SNAPSHOT_STRINGS_MAX / 2).unwrap();
    let empty_ids = change_of(ids, [&[], &[], &[]], &vec![0; 4 * ids as usize]);
    piled = piled.changed(&empty_ids).unwrap();
    assert_eq!(piled.changed(&empty_ids).err(), Some(SnapshotMalformed));
}

#[test]
fn a_whole_body_is_never_read_as_a_change_nor_a_change_as_a_whole_body() {
    let (base, change) = small_change();
    assert_eq!(
        change_head(&change),
        Ok(Some(ChangeHead {
            open_id: 7,
            base_revision: 3
        }))
    );
    assert_eq!(change_head(&change[..8]), Err(SnapshotMalformed));
    assert_eq!(decode_snapshot(&change).err(), Some(SnapshotMalformed));
    let whole = whole_body(&folder(&mut Dice(5)));
    assert_eq!(change_head(&whole), Ok(None));
    assert_eq!(change_head(&[]), Ok(None));
    assert_eq!(base.changed(&whole).err(), Some(SnapshotMalformed));
}
