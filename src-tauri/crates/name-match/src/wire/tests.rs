use std::collections::HashSet;

use super::*;
use crate::{SearchFilter, SearchProject};

fn graph() -> GraphSnapshot {
    GraphSnapshot {
        node_ids: vec![
            "capability:order".into(),
            "unknown:settlement".into(),
            "glossary:ledger".into(),
        ],
        node_kinds: vec![NodeKind::Capability, NodeKind::Unknown, NodeKind::Other],
        node_names: vec![
            vec!["Order flow".into(), "\u{c8fc}\u{bb38}".into()],
            vec!["Settlement".into()],
            vec!["Ledger term".into()],
        ],
        node_summaries: vec!["Takes the order".into(), String::new(), String::new()],
        node_projects: vec![vec![0], Vec::new(), Vec::new()],
        project_ids: vec!["shop".into()],
        document_kinds: vec![NodeKind::Capability, NodeKind::Document],
        document_slugs: vec!["capabilities/order-flow".into(), "notes/ledger".into()],
        document_paths: vec![
            "capabilities/order-flow.md".into(),
            "notes/ledger.md".into(),
        ],
        document_names: vec![vec!["Order flow".into()], vec!["Ledger".into()]],
        document_summaries: vec!["Takes the order".into(), String::new()],
        document_tags: vec![vec!["billing".into()], Vec::new()],
        projects: vec![
            SearchProject {
                slug: "shop".into(),
                name: "Shop".into(),
                tags: vec!["order".into()],
                ..SearchProject::default()
            },
            SearchProject {
                slug: "order".into(),
                name: "Orders".into(),
                is_hub: true,
                ..SearchProject::default()
            },
        ],
    }
}

fn ask_search(query: &str, kinds: &[&str]) -> Ask {
    Ask::Search {
        query: query.into(),
        filter: SearchFilter {
            kinds: kinds
                .iter()
                .map(|kind| kind.to_string())
                .collect::<HashSet<_>>(),
            ..SearchFilter::default()
        },
        limit: 20,
    }
}

#[test]
fn the_unknown_kind_is_its_own_filter() {
    let prepared = PreparedSnapshot::new(&graph());
    let Ok(Answer::Search(page)) = answer(&prepared, &ask_search("settle", &["unknown"]), || false)
    else {
        panic!("a search answers a page");
    };
    assert_eq!(page.hits.first().map(|hit| hit.node), Some(1));
    assert_eq!(page.total_by_kind.get("unknown"), Some(&1));
}

#[test]
fn a_name_filter_answers_one_flag_per_entry_of_its_list() {
    let prepared = PreparedSnapshot::new(&graph());
    let filter = |list, query: &str| {
        answer(
            &prepared,
            &Ask::NameFilter {
                list,
                query: query.into(),
            },
            || false,
        )
    };
    // "takes" is only in a summary, which the INDEX rule never reads.
    assert_eq!(
        filter(NameList::Concepts, "takes"),
        Ok(Answer::NameFilter(vec![false, false, false]))
    );
    assert_eq!(
        filter(NameList::Concepts, "order"),
        Ok(Answer::NameFilter(vec![true, false, false]))
    );
    assert_eq!(
        filter(NameList::Concepts, ""),
        Ok(Answer::NameFilter(vec![false, false, false]))
    );
    assert_eq!(
        filter(NameList::Documents, "notes/"),
        Ok(Answer::NameFilter(vec![false, true]))
    );
    assert_eq!(
        filter(NameList::Documents, ""),
        Ok(Answer::NameFilter(vec![true, true]))
    );
}

#[test]
fn a_near_title_compares_concepts_of_the_kind_asked_and_other_answers_nothing() {
    let prepared = PreparedSnapshot::new(&graph());
    let similar = |title: &str, kind| {
        answer(
            &prepared,
            &Ask::SimilarTitle {
                list: NameList::Concepts,
                title: title.into(),
                kind,
            },
            || false,
        )
    };
    let Ok(Answer::SimilarTitle(Some(found))) = similar(" order FLOW", NodeKind::Capability) else {
        panic!("an equal title of the same kind is found");
    };
    assert_eq!((found.candidate, found.score), (0, 1.0));
    assert_eq!(
        similar("Order flow", NodeKind::Domain),
        Ok(Answer::SimilarTitle(None))
    );
    assert_eq!(
        similar("Ledger term", NodeKind::Other),
        Ok(Answer::SimilarTitle(None))
    );
}

/// Two concepts share the typed title's words and only the farther one has a document: the check
/// before a create reads the documents, so the concept without one never hides it.
#[test]
fn a_near_title_among_documents_passes_over_a_concept_without_one() {
    let mut graph = graph();
    graph.node_ids.push("capability:order-flow-check".into());
    graph.node_kinds.push(NodeKind::Capability);
    graph.node_names.push(vec!["Order flow check".into()]);
    graph.node_summaries.push(String::new());
    graph.node_projects.push(Vec::new());
    let prepared = PreparedSnapshot::new(&graph);
    let nearest = |list| {
        let ask = Ask::SimilarTitle {
            list,
            title: "Order flow check".into(),
            kind: NodeKind::Capability,
        };
        match answer(&prepared, &ask, || false) {
            Ok(Answer::SimilarTitle(Some(found))) => (found.candidate, found.score),
            other => panic!("nothing close was found: {other:?}"),
        }
    };
    assert_eq!(nearest(NameList::Concepts), (3, 1.0));
    assert_eq!(nearest(NameList::Documents), (0, 2.0 / 3.0));
}

#[test]
fn a_near_title_among_concepts_reads_every_name_a_person_may_see() {
    let mut graph = graph();
    let names = [
        "Refund handling",
        "\u{d658}\u{bd88} \u{cc98}\u{b9ac}",
        "\u{8fd4}\u{91d1}",
    ];
    graph.node_ids.push("capability:refund".into());
    graph.node_kinds.push(NodeKind::Capability);
    graph
        .node_names
        .push(names.iter().map(|name| (*name).to_string()).collect());
    graph.node_summaries.push(String::new());
    graph.node_projects.push(Vec::new());
    let prepared = PreparedSnapshot::new(&graph);
    let nearest = |title: &str, kind| {
        let ask = Ask::SimilarTitle {
            list: NameList::Concepts,
            title: title.into(),
            kind,
        };
        match answer(&prepared, &ask, || false) {
            Ok(Answer::SimilarTitle(found)) => found.map(|found| (found.candidate, found.score)),
            other => panic!("the check was not answered: {other:?}"),
        }
    };
    for name in names {
        assert_eq!(
            nearest(name, NodeKind::Capability),
            Some((3, 1.0)),
            "{name}"
        );
    }
    // Two of the three words typed are the Korean name's.
    let close = format!("{} \u{c815}\u{cc45}", names[1]);
    assert_eq!(nearest(&close, NodeKind::Capability), Some((3, 2.0 / 3.0)));
    assert_eq!(nearest(names[1], NodeKind::Domain), None);
}

#[test]
fn projects_are_ranked_from_the_snapshot() {
    let prepared = PreparedSnapshot::new(&graph());
    let ranked = |query: &str, is_hub, limit| {
        let ask = Ask::Projects {
            query: query.into(),
            is_hub,
            limit,
        };
        match answer(&prepared, &ask, || false) {
            Ok(Answer::Projects(page)) => (
                page.hits.iter().map(|hit| hit.project).collect::<Vec<_>>(),
                page.total,
            ),
            other => panic!("not a project page: {other:?}"),
        }
    };
    assert_eq!(ranked("order", None, 20), (vec![1, 0], 2));
    assert_eq!(ranked("order", None, 1), (vec![1], 2));
    assert_eq!(ranked("order", Some(false), 20), (vec![0], 1));
    assert_eq!(ranked(" ", None, 20), (vec![], 0));
}

#[test]
fn every_question_stops_when_its_caller_no_longer_wants_it() {
    let prepared = PreparedSnapshot::new(&graph());
    let asks = [
        ask_search("order", &[]),
        Ask::NameFilter {
            list: NameList::Concepts,
            query: "order".into(),
        },
        Ask::NameFilter {
            list: NameList::Documents,
            query: "order".into(),
        },
        Ask::SimilarTitle {
            list: NameList::Concepts,
            title: "Order".into(),
            kind: NodeKind::Capability,
        },
        Ask::SimilarTitle {
            list: NameList::Concepts,
            title: "Order".into(),
            kind: NodeKind::Other,
        },
        Ask::Projects {
            query: "order".into(),
            is_hub: None,
            limit: 20,
        },
        Ask::Projects {
            query: String::new(),
            is_hub: None,
            limit: 20,
        },
    ];
    for ask in &asks {
        assert_eq!(answer(&prepared, ask, || true), Err(Stopped), "{ask:?}");
    }
}

#[test]
fn a_name_filter_reply_is_the_stamp_the_count_and_a_bit_per_entry() {
    let flags = [true, false, false, true, false, false, false, false, true];
    let reply = encode_name_filter_reply([3, 4, 5], &flags);
    let mut expected = Vec::new();
    for part in [3u32, 4, 5, 9] {
        expected.extend(part.to_le_bytes());
    }
    expected.extend([0b0000_1001, 0b0000_0001]);
    assert_eq!(reply, expected);
    assert_eq!(encode_name_filter_reply([0, 0, 0], &[]).len(), 16);
}

#[test]
fn bytes_alone_are_answered_and_malformed_bytes_are_refused() {
    let mut body = vec![SNAPSHOT_FORMAT_VERSION];
    body.extend([0u8; 20]);
    assert_eq!(
        answer_snapshot(&body, &ask_search("x", &[]), || false),
        Ok(Answer::Search(SearchPage {
            hits: Vec::new(),
            total: 0,
            total_by_kind: Default::default(),
        }))
    );
    body.push(0);
    assert_eq!(
        answer_snapshot(&body, &ask_search("x", &[]), || false),
        Err(WireError::Malformed)
    );
}
