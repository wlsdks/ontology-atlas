//! What a change reaches, the folder's health and its changes, over a folder held in memory.

#![allow(clippy::panic, reason = "an answer to another question fails the test")]

use std::sync::Arc;

use confined_files::{MemoryFileIn, MemoryFolder};
use folder_answers::FolderRows;
use folder_answers::graph::{
    ChangeBaseline, ChangesAnswer, ChangesQuestion, FirstChangeBaseline, GraphChanges,
    OutwardReach, ReachAnswer, ReachQuestion, ShortPath, changes, health, reach,
};
use open_folder::{Cancellation, FolderMessage, OpenFolder};

/// The folder of `files`, each a path without `.md` and the lines of its frontmatter.
fn held(files: &[(&str, &str)]) -> OpenFolder {
    let files = files
        .iter()
        .map(|(slug, text)| MemoryFileIn {
            relative: format!("{slug}.md"),
            modified_ms: 1_750_000_000_000,
            bytes: Some(text.as_bytes().to_vec()),
        })
        .collect();
    // The files are gone once this is, so it outlives the read.
    let files = MemoryFolder::new(files).expect("a folder");
    let mut folder = OpenFolder::new(files.root(), 1);
    folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
    folder
}

fn dependents(folder: &OpenFolder, concept: &str) -> Option<Vec<Vec<String>>> {
    let question = ReachQuestion::Around {
        concept: concept.to_string(),
    };
    match reach(&FolderRows::of(folder), &question) {
        ReachAnswer::Around { dependents } => dependents.map(|layers| {
            layers
                .iter()
                .map(|layer| layer.iter().map(ToString::to_string).collect())
                .collect()
        }),
        other => panic!("another answer: {other:?}"),
    }
}

fn outward(folder: &OpenFolder, concept: &str, locale: &str) -> OutwardReach {
    let question = ReachQuestion::Outward {
        concept: concept.to_string(),
        locale: locale.to_string(),
    };
    match reach(&FolderRows::of(folder), &question) {
        ReachAnswer::Outward { reach } => reach.expect("a concept"),
        other => panic!("another answer: {other:?}"),
    }
}

fn path(folder: &OpenFolder, from: &str, to: &str) -> Option<ShortPath> {
    let question = ReachQuestion::Path {
        from: from.to_string(),
        to: to.to_string(),
    };
    match reach(&FolderRows::of(folder), &question) {
        ReachAnswer::Path { path } => path,
        other => panic!("another answer: {other:?}"),
    }
}

#[test]
fn a_change_reaches_every_dependent_by_its_fewest_hops_and_a_cycle_ends() {
    let folder = held(&[
        (
            "capabilities/a",
            "---\nkind: capability\ndepends_on: [e]\n---\n",
        ),
        (
            "capabilities/b",
            "---\nkind: capability\ndepends_on: [a]\n---\n",
        ),
        (
            "capabilities/c",
            "---\nkind: capability\ndependencies: [a, b]\n---\n",
        ),
        (
            "capabilities/d",
            "---\nkind: capability\nrelates: [a]\n---\n",
        ),
        (
            "capabilities/e",
            "---\nkind: capability\ndepends_on: [c, e]\n---\n",
        ),
    ]);
    let first = vec!["capability:b".to_string(), "capability:c".to_string()];
    assert_eq!(
        dependents(&folder, "capability:a"),
        Some(vec![first, vec!["capability:e".to_string()]])
    );
    assert_eq!(
        dependents(&folder, "capability:d"),
        Some(Vec::new()),
        "a relation that is no dependency carries no change"
    );
    assert_eq!(dependents(&folder, "capability:gone"), None);
}

#[test]
fn a_change_takes_no_way_through_a_note_the_map_does_not_draw() {
    let folder = held(&[
        ("capabilities/a", "---\nkind: capability\n---\n"),
        (
            "documents/note",
            "---\nkind: document\ndepends_on: [capabilities/a]\n---\n",
        ),
        (
            "capabilities/b",
            "---\nkind: capability\ndepends_on: [documents/note]\n---\n",
        ),
    ]);
    assert_eq!(dependents(&folder, "capability:a"), Some(Vec::new()));
}

#[test]
fn outward_leaves_out_a_concept_that_is_only_listed_and_held_elsewhere() {
    let folder = held(&[
        (
            "capabilities/buy",
            "---\nkind: capability\nelements: [cart]\n---\n",
        ),
        (
            "capabilities/sell",
            "---\nkind: capability\nelements: [cart]\n---\n",
        ),
        ("elements/cart", "---\nkind: element\n---\n"),
    ]);
    let within_a_step = |concept: &str| outward(&folder, concept, "en").by_depth[0].concepts;
    let mut reached = ["capability:buy", "capability:sell"].map(within_a_step);
    reached.sort_unstable();
    assert_eq!(reached, [0, 1]);
}

#[test]
fn outward_counts_by_domain_within_each_depth_and_names_it_in_the_language() {
    let folder = held(&[
        (
            "domains/a",
            "---\nkind: domain\ntitle: Alpha\ncapabilities: [a1]\n---\n",
        ),
        (
            "domains/b",
            "---\nkind: domain\ntitle: Beta\ndisplay_ko: 나\ncapabilities: [b1]\n---\n",
        ),
        (
            "domains/c",
            "---\nkind: domain\ntitle: Gamma\ndisplay_ko: 가\ncapabilities: [c1]\n---\n",
        ),
        (
            "capabilities/a1",
            "---\nkind: capability\ndepends_on: [b1, c1]\nelements: [a2]\n---\n",
        ),
        ("elements/a2", "---\nkind: element\n---\n"),
        (
            "capabilities/b1",
            "---\nkind: capability\ndepends_on: [project]\n---\n",
        ),
        ("capabilities/c1", "---\nkind: capability\n---\n"),
        ("project", "---\nkind: project\n---\n"),
    ]);
    let rows = |reach: &OutwardReach, depth: usize| -> Vec<(Option<String>, u32, bool)> {
        reach.by_depth[depth]
            .domains
            .iter()
            .map(|row| {
                (
                    row.title.as_deref().map(str::to_string),
                    row.concepts,
                    row.is_own,
                )
            })
            .collect()
    };
    let named = |name: &str| Some(name.to_string());
    let english = outward(&folder, "domain:a", "en");
    assert_eq!(english.total_concepts, 8);
    assert_eq!(
        english.by_depth.each_ref().map(|depth| depth.concepts),
        [1, 4, 5]
    );
    assert_eq!(rows(&english, 0), [(named("Alpha"), 1, true)]);
    assert_eq!(
        rows(&english, 1),
        [
            (named("Alpha"), 2, true),
            (named("Beta"), 1, false),
            (named("Gamma"), 1, false)
        ]
    );
    assert_eq!(rows(&english, 2)[1], (None, 1, false), "in no domain");
    assert_eq!(
        rows(&outward(&folder, "domain:a", "ko"), 1)[1..],
        [(named("가"), 1, false), (named("나"), 1, false)]
    );
    assert_eq!(
        outward(&folder, "capability:c1", "en").by_depth[2].concepts,
        0
    );
}

#[test]
fn a_path_is_the_shortest_either_way_and_a_tie_takes_the_first_id() {
    let folder = held(&[
        (
            "capabilities/a",
            "---\nkind: capability\ndepends_on: [c, b]\n---\n",
        ),
        ("capabilities/b", "---\nkind: capability\n---\n"),
        ("capabilities/c", "---\nkind: capability\n---\n"),
        (
            "capabilities/d",
            "---\nkind: capability\nrelates: [b, c]\ndepends_on: [b]\n---\n",
        ),
        ("capabilities/alone", "---\nkind: capability\n---\n"),
        (
            "documents/note",
            "---\nkind: document\nrelates: [a, alone]\n---\n",
        ),
    ]);
    let found = path(&folder, "capability:a", "capability:d").expect("a path");
    let texts: Vec<&str> = found.concepts.iter().map(|id| &**id).collect();
    assert_eq!(texts, ["capability:a", "capability:b", "capability:d"]);
    assert_eq!(
        found.relations,
        [
            "capability:a--depends_on-->capability:b",
            "capability:d--depends_on-->capability:b"
        ],
        "of two relations between one pair, the first by name"
    );
    assert_eq!(
        path(&folder, "capability:a", "capability:a"),
        Some(ShortPath {
            concepts: vec![Arc::from("capability:a")],
            relations: Vec::new()
        })
    );
    assert_eq!(
        path(&folder, "capability:a", "capability:alone"),
        None,
        "only a note the map does not draw joins them"
    );
    assert_eq!(path(&folder, "capability:a", "capability:gone"), None);
}

#[test]
fn a_folder_without_uids_is_judged_and_its_islands_named() {
    let folder = held(&[
        ("domains/a", "---\nkind: domain\ncapabilities: [b]\n---\n"),
        ("capabilities/b", "---\nkind: capability\nnot a key\n---\n"),
        (
            "capabilities/c",
            "---\nkind: capability\nrelates: [gone]\n---\n",
        ),
        ("plain", "A note.\n"),
    ]);
    let answer = health(folder.notes());
    let counts: Vec<(&str, &str, usize)> = answer
        .checks
        .iter()
        .map(|check| (check.id, check.status, check.count))
        .collect();
    assert_eq!(
        counts,
        [
            ("vault_present", "pass", 3),
            ("compile_issues", "warn", 2),
            ("unresolved_edges", "warn", 1),
            ("dependency_cycles", "pass", 0),
            ("relation_recommendations", "pass", 0),
            ("components", "info", 2),
        ]
    );
    assert_eq!(answer.status, "needs_attention");
    assert_eq!(answer.islands, [["capabilities/c"]]);
}

const SHOP: [(&str, &str); 3] = [
    (
        "domains/결제",
        "---\nkind: domain\ntitle: 결제 😀\ncapabilities: [a, a-b]\n---\n\n요약 ﬀ.\n",
    ),
    (
        "capabilities/a",
        "---\nkind: capability\ntitle: A\ndepends_on: [a-b, a]\n---\n\nFirst.\n",
    ),
    (
        "capabilities/a-b",
        "---\nkind: capability\ntitle: A then B\nrelates: [a]\n---\n",
    ),
];

fn texts(texts: &[&str]) -> Vec<Arc<str>> {
    texts.iter().map(|text| Arc::from(*text)).collect()
}

/// What the page's TypeScript stored for [`SHOP`] before Rust made the baseline.
fn stored_by_the_page() -> ChangeBaseline {
    ChangeBaseline {
        v: 2,
        taken_at: 1234.0,
        ids: texts(&["capability:a", "capability:a-b", "domain:결제"]),
        sigs: vec![
            5_569_075_736_165_520,
            1_598_340_383_321_430,
            8_470_677_308_220_270,
        ],
        kinds: texts(&["capability", "domain"]),
        kind_of: vec![0, 0, 1],
        types: texts(&["depends_on", "related_to", "contains"]),
        edges: vec![0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 0, 2, 2, 1, 2],
    }
}

fn compared(folder: &OpenFolder, baseline: ChangeBaseline) -> GraphChanges {
    match changes(
        &FolderRows::of(folder),
        ChangesQuestion::Compare { baseline },
    ) {
        ChangesAnswer::Compare { changes } => changes,
        other => panic!("another answer: {other:?}"),
    }
}

#[test]
fn a_baseline_is_byte_for_byte_the_one_the_page_stored_before() {
    let folder = held(&SHOP);
    let marked = changes(
        &FolderRows::of(&folder),
        ChangesQuestion::Mark { taken_at: 1234.0 },
    );
    assert_eq!(
        marked,
        ChangesAnswer::Mark {
            baseline: stored_by_the_page()
        }
    );
    assert_eq!(compared(&folder, stored_by_the_page()).total, 0);
}

#[test]
fn every_kind_of_change_is_counted_once_and_what_it_touched_is_named() {
    let [shop, a, _] = SHOP;
    let folder = held(&[
        shop,
        (
            a.0,
            "---\nkind: capability\ntitle: A\ndepends_on: [a]\n---\n\nFirst.\n",
        ),
        ("capabilities/new", "---\nkind: capability\n---\n"),
    ]);
    // `a-b` lost its note and stays as a name another concept still uses: the same id with another title.
    let changes = compared(&folder, stored_by_the_page());
    assert_eq!(
        changes,
        GraphChanges {
            total: 5,
            added_concepts: 1,
            changed_concepts: 2,
            removed_concepts: 0,
            added_relations: 0,
            removed_relations: 2,
            touched: texts(&["capability:new", "capability:a", "capability:a-b"]),
        }
    );

    let emptied = compared(&held(&[]), stored_by_the_page());
    assert_eq!(
        (emptied.removed_concepts, emptied.removed_relations),
        (3, 5)
    );
    assert!(emptied.touched.is_empty());
}

#[test]
fn a_stored_baseline_with_places_out_of_range_still_answers() {
    let broken = ChangeBaseline {
        edges: vec![9, 9, 9, 0, 1, 0, 7],
        sigs: vec![1; 8],
        ..stored_by_the_page()
    };
    assert_eq!(compared(&held(&SHOP), broken).added_relations, 4);
}

#[test]
fn the_first_form_is_renewed_with_its_signatures_hashed() {
    let pair = |left: &str, right: &str| (left.to_string(), right.to_string());
    let first = FirstChangeBaseline {
        taken_at: 9.0,
        node_sigs: vec![pair("a", "capability\u{1}A\u{1}é😀\u{1}"), pair("b", "")],
        node_kinds: vec![pair("a", "capability")],
        edge_keys: vec!["a\u{1}z\u{1}depends_on".to_string(), "broken".to_string()],
    };
    let ChangesAnswer::Renew { baseline } = changes(
        &FolderRows::of(&held(&[])),
        ChangesQuestion::Renew { first },
    ) else {
        panic!("another answer");
    };
    assert_eq!(
        baseline,
        ChangeBaseline {
            v: 2,
            taken_at: 9.0,
            ids: texts(&["a", "b", "z"]),
            sigs: vec![4_808_486_243_815_999, 3_338_908_027_751_811],
            kinds: texts(&["capability"]),
            kind_of: vec![0, -1],
            types: texts(&["depends_on"]),
            edges: vec![0, 2, 0],
        }
    );
}
