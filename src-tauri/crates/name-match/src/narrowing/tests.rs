use super::*;
use crate::wire::{GraphSnapshot, PreparedSnapshot};

/// Payments (0) holds Authorize (2) and Refund (3); Workbench (1) holds Board (4) and the
/// element Card (5). Board depends on Authorize and Refund; Refund depends on Authorize.
fn shop() -> PreparedSnapshot {
    let concepts: [(&str, NodeKind, &[&str]); 6] = [
        (
            "domain:payment",
            NodeKind::Domain,
            &["Payments", "\u{acb0}\u{c81c}"],
        ),
        ("domain:workbench", NodeKind::Domain, &["Workbench"]),
        (
            "capability:authorize",
            NodeKind::Capability,
            &["Payment Authorization"],
        ),
        (
            "capability:refund",
            NodeKind::Capability,
            &["Refund Processing"],
        ),
        ("capability:board", NodeKind::Capability, &["Board"]),
        ("element:card", NodeKind::Element, &["Payment card"]),
    ];
    let graph = GraphSnapshot {
        node_ids: concepts.iter().map(|(id, ..)| (*id).to_string()).collect(),
        node_kinds: concepts.iter().map(|(_, kind, _)| *kind).collect(),
        node_names: concepts
            .iter()
            .map(|(.., names)| names.iter().map(ToString::to_string).collect())
            .collect(),
        node_summaries: vec![String::new(); concepts.len()],
        node_projects: vec![Vec::new(); concepts.len()],
        ..GraphSnapshot::default()
    };
    let facts = |review, created_by| ConceptFacts { review, created_by };
    PreparedSnapshot::new(&graph).with_facts(SearchFacts::new(
        vec![
            facts(Review::NotChecked, CreatedBy::Agent),
            facts(Review::NotChecked, CreatedBy::Person),
            facts(Review::Checked, CreatedBy::Agent),
            facts(Review::ChangedAfter, CreatedBy::Agent),
            facts(Review::NeedsDecision, CreatedBy::Unknown),
            facts(Review::NotChecked, CreatedBy::Agent),
        ],
        Lists::new([vec![], vec![], vec![0], vec![0], vec![1], vec![1]]),
        vec![0, 1],
        Lists::new([vec![], vec![], vec![], vec![2], vec![2, 3], vec![]]),
        Lists::new([vec![], vec![], vec![3, 4], vec![4], vec![], vec![]]),
    ))
}

fn ask(query: &str, values: Vec<FilterValue>) -> NarrowedAsk {
    NarrowedAsk {
        query: query.into(),
        limit: 50,
        filter: SearchFilter::default(),
        narrowing: Narrowing {
            values,
            relation_concept: None,
        },
        count: None,
        offer: None,
        git: GitMarks::reading(),
    }
}

fn rows(prepared: &PreparedSnapshot, ask: &NarrowedAsk) -> Vec<usize> {
    let page = prepared.narrowed(ask, || false).unwrap();
    let mut rows: Vec<usize> = page.page.hits.iter().map(|hit| hit.node).collect();
    rows.sort_unstable();
    rows
}

fn counts(prepared: &PreparedSnapshot, ask: &NarrowedAsk) -> Vec<(FilterValue, ValueCount)> {
    prepared.narrowed(ask, || false).unwrap().counts.unwrap()
}

fn words() -> Arc<OfferWords> {
    Arc::new(OfferWords::new([
        (FilterValue::Changed(ChangedWindow::Day), "Last 1d".into()),
        (FilterValue::Changed(ChangedWindow::Week), "Last 7d".into()),
        (
            FilterValue::Changed(ChangedWindow::Month),
            "Last 30d".into(),
        ),
        (
            FilterValue::Review(ReviewValue::NotChecked),
            "Not checked yet".into(),
        ),
        (FilterValue::Review(ReviewValue::Checked), "Checked".into()),
        (FilterValue::CreatedBy(CreatedBy::Agent), "An agent".into()),
        (FilterValue::Kind(NodeKind::Capability), "Capability".into()),
    ]))
}

fn known_git(week: Vec<bool>) -> GitMarks {
    GitMarks {
        changed: Ok([vec![false; 6], week, vec![true; 6]]),
        code_changed: Err(GitUnknown::NotCompared),
    }
}

#[test]
fn values_of_one_filter_widen_and_filters_narrow() {
    let prepared = shop();
    let payments_or_workbench = vec![FilterValue::Domain(0), FilterValue::Domain(1)];
    assert_eq!(
        rows(&prepared, &ask("", payments_or_workbench.clone())),
        [2, 3, 4, 5]
    );
    let mut and_agent = payments_or_workbench;
    and_agent.push(FilterValue::CreatedBy(CreatedBy::Agent));
    assert_eq!(rows(&prepared, &ask("", and_agent.clone())), [2, 3, 5]);
    and_agent.push(FilterValue::Review(ReviewValue::Checked));
    assert_eq!(rows(&prepared, &ask("", and_agent)), [2]);
    // The query applies with the filters.
    assert_eq!(
        rows(&prepared, &ask("payment", vec![FilterValue::Domain(0)])),
        [2]
    );
}

#[test]
fn an_opened_filter_counts_without_its_own_choice_and_with_every_other() {
    let prepared = shop();
    let mut asked = ask(
        "",
        vec![
            FilterValue::Domain(0),
            FilterValue::Review(ReviewValue::Checked),
        ],
    );
    asked.count = Some(FilterKey::Review);
    let review = counts(&prepared, &asked);
    assert_eq!(
        review,
        [
            (FilterValue::Review(ReviewValue::NeedsDecision), Ok(0)),
            (FilterValue::Review(ReviewValue::ChangedAfter), Ok(1)),
            (FilterValue::Review(ReviewValue::Checked), Ok(1)),
            (FilterValue::Review(ReviewValue::NotChecked), Ok(0)),
            (
                FilterValue::Review(ReviewValue::CodeChanged),
                Err(GitUnknown::Reading)
            ),
        ]
    );
    asked.count = Some(FilterKey::Domain);
    assert_eq!(
        counts(&prepared, &asked),
        [
            (FilterValue::Domain(0), Ok(1)),
            (FilterValue::Domain(1), Ok(0)),
        ]
    );
    // A plain search counts nothing.
    asked.count = None;
    assert!(
        prepared
            .narrowed(&asked, || false)
            .unwrap()
            .counts
            .is_none()
    );
}

#[test]
fn counts_follow_the_query_and_the_page_says_how_many_concepts_there_are() {
    let prepared = shop();
    let mut asked = ask("payment", Vec::new());
    asked.count = Some(FilterKey::Domain);
    let page = prepared.narrowed(&asked, || false).unwrap();
    assert_eq!(page.concept_count, 6);
    assert_eq!(page.page.total, 3);
    assert_eq!(
        page.counts.unwrap(),
        [
            (FilterValue::Domain(0), Ok(1)),
            (FilterValue::Domain(1), Ok(1)),
        ]
    );
}

#[test]
fn a_value_git_cannot_decide_is_set_aside_and_counted_as_unknown() {
    let prepared = shop();
    let mut asked = ask("", vec![FilterValue::Changed(ChangedWindow::Week)]);
    asked.count = Some(FilterKey::Changed);
    let page = prepared.narrowed(&asked, || false).unwrap();
    assert_eq!(page.page.total, 6);
    assert_eq!(
        page.set_aside,
        [(
            FilterValue::Changed(ChangedWindow::Week),
            GitUnknown::Reading
        )]
    );
    assert!(
        page.counts
            .unwrap()
            .iter()
            .all(|(_, count)| *count == Err(GitUnknown::Reading))
    );
    asked.git = known_git(vec![false, false, true, false, true, false]);
    let page = prepared.narrowed(&asked, || false).unwrap();
    assert_eq!(page.page.total, 2);
    assert_eq!(
        page.counts.unwrap(),
        [
            (FilterValue::Changed(ChangedWindow::Day), Ok(0)),
            (FilterValue::Changed(ChangedWindow::Week), Ok(2)),
            (FilterValue::Changed(ChangedWindow::Month), Ok(6)),
        ]
    );
}

#[test]
fn relations_read_one_hop_each_way_from_the_selected_concept() {
    let prepared = shop();
    let mut asked = ask("", vec![FilterValue::Relation(Direction::DependsOn)]);
    asked.narrowing.relation_concept = Some(4);
    assert_eq!(rows(&prepared, &asked), [2, 3]);
    asked.narrowing.values = vec![FilterValue::Relation(Direction::UsedBy)];
    asked.narrowing.relation_concept = Some(2);
    assert_eq!(rows(&prepared, &asked), [3, 4]);
    asked.count = Some(FilterKey::Relation);
    assert_eq!(
        counts(&prepared, &asked),
        [
            (FilterValue::Relation(Direction::DependsOn), Ok(0)),
            (FilterValue::Relation(Direction::UsedBy), Ok(2)),
        ]
    );
    // Nothing selected: Relations lists no value.
    asked.narrowing = Narrowing::default();
    assert!(counts(&prepared, &asked).is_empty());
}

fn offered(prepared: &PreparedSnapshot, query: &str, git: GitMarks) -> Option<Offered> {
    let mut asked = ask(query, Vec::new());
    asked.offer = Some(words());
    asked.git = git;
    prepared.narrowed(&asked, || false).unwrap().offered
}

#[test]
fn one_word_offers_the_domain_it_names_with_what_it_would_leave() {
    let prepared = shop();
    let row = offered(&prepared, "payments", GitMarks::reading()).unwrap();
    assert_eq!(row.values, [FilterValue::Domain(0)]);
    assert_eq!(row.rest, "");
    assert_eq!(row.count, 2);
    // A word that names nothing whole offers nothing: "payment" is a search.
    assert_eq!(offered(&prepared, "payment", GitMarks::reading()), None);
}

#[test]
fn two_values_in_one_query_make_one_row_and_the_rest_stays_as_typed() {
    let prepared = shop();
    let week = vec![false, false, false, false, true, true];
    let row = offered(&prepared, "Workbench  7d Card", known_git(week)).unwrap();
    assert_eq!(
        row.values,
        [
            FilterValue::Domain(1),
            FilterValue::Changed(ChangedWindow::Week)
        ]
    );
    assert_eq!(row.rest, "Card");
    assert_eq!(row.count, 1);
    // While Git reads, "7d" names nothing it can decide and stays in the query.
    let row = offered(&prepared, "workbench 7d", GitMarks::reading()).unwrap();
    assert_eq!(row.values, [FilterValue::Domain(1)]);
    assert_eq!(row.rest, "7d");
    let row = offered(&prepared, "payments not checked yet", GitMarks::reading()).unwrap();
    assert_eq!(
        row.values,
        [
            FilterValue::Domain(0),
            FilterValue::Review(ReviewValue::NotChecked)
        ]
    );
    assert_eq!(row.count, 0);
}

#[test]
fn hangul_offers_by_the_composed_the_decomposed_and_the_initials() {
    let prepared = shop();
    // "gyeolje" (payment) composed, decomposed as macOS writes it, and its initials.
    for typed in [
        "\u{acb0}\u{c81c}",
        "\u{1100}\u{1167}\u{11af}\u{110c}\u{1166}",
        "\u{3131}\u{3148}",
    ] {
        let row = offered(&prepared, typed, GitMarks::reading());
        assert_eq!(
            row.map(|row| row.values),
            Some(vec![FilterValue::Domain(0)]),
            "{typed:?}"
        );
    }
    // A syllable in progress names nothing yet.
    assert_eq!(offered(&prepared, "\u{acb0}", GitMarks::reading()), None);
}

#[test]
fn an_id_or_a_path_is_matched_as_one_and_never_offered() {
    let prepared = shop();
    for typed in [
        "domain:payment",
        "domains/payment",
        "payments domain:payment",
    ] {
        assert_eq!(
            offered(&prepared, typed, GitMarks::reading()),
            None,
            "{typed}"
        );
    }
}

#[test]
fn an_active_value_is_not_offered_again() {
    let prepared = shop();
    let mut asked = ask("payments", vec![FilterValue::Domain(0)]);
    asked.offer = Some(words());
    assert_eq!(prepared.narrowed(&asked, || false).unwrap().offered, None);
}

#[test]
fn a_kind_and_a_fixed_value_are_offered_by_the_names_the_page_handed_over() {
    let prepared = shop();
    let row = offered(&prepared, "an agent capability", GitMarks::reading()).unwrap();
    assert_eq!(
        row.values,
        [
            FilterValue::CreatedBy(CreatedBy::Agent),
            FilterValue::Kind(NodeKind::Capability)
        ]
    );
    assert_eq!(row.count, 2);
}

#[test]
fn a_narrowed_search_with_nothing_asked_lists_what_the_plain_search_lists() {
    let prepared = shop();
    for query in ["", "pay", "\u{3131}", "domain:payment", "zzz"] {
        let plain = match crate::wire::answer(
            &prepared,
            &crate::wire::Ask::Search {
                query: query.into(),
                filter: SearchFilter::default(),
                limit: 50,
            },
            || false,
        )
        .unwrap()
        {
            crate::wire::Answer::Search(page) => page,
            _ => unreachable!("a search answers a search"),
        };
        assert_eq!(
            prepared
                .narrowed(&ask(query, Vec::new()), || false)
                .unwrap()
                .page,
            plain
        );
    }
}
