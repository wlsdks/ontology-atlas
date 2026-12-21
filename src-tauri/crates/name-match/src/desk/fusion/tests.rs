#![allow(
    clippy::indexing_slicing,
    reason = "a test: a bad case should fail loudly"
)]

use super::*;

#[derive(Debug, Clone, PartialEq)]
struct Lead {
    id: &'static str,
    claim: bool,
}

const EVEN: [f64; 2] = [1.0, 1.0];

fn claim(id: &'static str, score: f64) -> ScoredItem<Lead> {
    ScoredItem {
        item: Lead { id, claim: true },
        score,
    }
}

fn source(id: &'static str, score: f64) -> ScoredItem<Lead> {
    ScoredItem {
        item: Lead { id, claim: false },
        score,
    }
}

fn claim_first(a: &Lead, b: &Lead) -> Ordering {
    b.claim.cmp(&a.claim)
}

fn fused(
    lists: Vec<Vec<ScoredItem<Lead>>>,
    weights: &[f64],
    fold: impl Fn(&Lead) -> Vec<String>,
) -> Vec<FusedItem<Lead>> {
    fuse_scored_lists(
        lists,
        weights,
        |lead| lead.id.to_string(),
        claim_first,
        fold,
    )
}

fn ids(fused: &[FusedItem<Lead>]) -> Vec<&'static str> {
    fused.iter().map(|lead| lead.item.id).collect()
}

fn no_fold(_: &Lead) -> Vec<String> {
    Vec::new()
}

#[test]
fn orders_items_by_score_across_lists_not_by_their_place_in_a_list() {
    let found = fused(
        vec![
            vec![claim("c1", 0.9), claim("c2", 0.2)],
            vec![source("s1", 0.5)],
        ],
        &EVEN,
        no_fold,
    );
    assert_eq!(ids(&found), ["c1", "s1", "c2"]);
}

#[test]
fn weighs_each_list() {
    let lists = || vec![vec![claim("words", 0.3)], vec![source("meaning", 0.9)]];
    assert_eq!(
        ids(&fused(lists(), &[1.0, 1.0], no_fold)),
        ["meaning", "words"]
    );
    assert_eq!(
        ids(&fused(lists(), &[4.0, 1.0], no_fold)),
        ["words", "meaning"]
    );
}

#[test]
fn adds_the_scores_of_an_item_two_lists_hold() {
    let found = fused(
        vec![
            vec![claim("a", 0.6), claim("shared", 0.4)],
            vec![source("b", 0.7), claim("shared", 0.4)],
        ],
        &EVEN,
        no_fold,
    );
    assert_eq!(ids(&found), ["shared", "b", "a"]);
    assert_eq!(found[0].lists, [0, 1]);
    assert_eq!(found[1].lists, [1]);
}

#[test]
fn breaks_equal_scores_with_the_tie_rule_then_the_key() {
    let found = fused(
        vec![vec![source("a-source", 1.0)], vec![claim("z-claim", 1.0)]],
        &EVEN,
        no_fold,
    );
    assert_eq!(ids(&found), ["z-claim", "a-source"]);
    let found = fused(
        vec![vec![source("b", 1.0)], vec![source("a", 1.0)]],
        &EVEN,
        no_fold,
    );
    assert_eq!(ids(&found), ["a", "b"]);
}

#[test]
fn returns_the_same_order_whichever_list_comes_first() {
    let words = || {
        vec![
            claim("c1", 0.7),
            claim("shared", 0.1 + 0.2),
            claim("c3", 0.2),
        ]
    };
    let meaning = || vec![source("s3", 0.3), claim("shared", 0.6), claim("c1", 0.1)];
    let forward = fused(vec![words(), meaning()], &[1.0, 0.7], no_fold);
    let backward = fused(vec![meaning(), words()], &[0.7, 1.0], no_fold);
    assert_eq!(ids(&backward), ids(&forward));
}

#[test]
fn counts_an_item_once_per_list_at_its_best_score_there() {
    let found = fused(
        vec![
            vec![claim("a", 0.2), claim("a", 0.8)],
            vec![claim("b", 0.7)],
        ],
        &EVEN,
        no_fold,
    );
    assert_eq!(ids(&found), ["a", "b"]);
    assert_eq!(
        found
            .iter()
            .map(|lead| lead.lists.clone())
            .collect::<Vec<_>>(),
        [vec![0], vec![1]]
    );
}

#[test]
fn folds_an_item_into_its_host_which_keeps_the_better_score_of_each_list() {
    let fold = |lead: &Lead| {
        if lead.id == "s1" {
            vec!["c3".to_string()]
        } else {
            Vec::new()
        }
    };
    let found = fused(
        vec![
            vec![claim("c1", 0.6), claim("c2", 0.5), claim("c3", 0.4)],
            vec![source("s1", 0.9), source("s2", 0.1)],
        ],
        &EVEN,
        fold,
    );
    assert_eq!(ids(&found), ["c3", "c1", "c2", "s2"]);
    assert_eq!(found[0].lists, [0, 1]);
}

#[test]
fn never_lowers_a_host_and_leaves_an_item_whose_host_is_absent() {
    let fold = |lead: &Lead| match lead.id {
        "s1" => vec!["c1".to_string()],
        "s2" => vec!["missing".to_string()],
        _ => Vec::new(),
    };
    let found = fused(
        vec![
            vec![claim("c1", 0.9), claim("c2", 0.3), source("s1", 0.1)],
            vec![source("s2", 0.5)],
        ],
        &EVEN,
        fold,
    );
    assert_eq!(ids(&found), ["c1", "s2", "c2"]);
    assert_eq!(found[0].lists, [0]);
}

#[test]
fn folds_into_the_best_scoring_host_whichever_list_comes_first() {
    let fold = |lead: &Lead| {
        if lead.id == "s1" {
            vec!["c2".to_string(), "c1".to_string()]
        } else {
            Vec::new()
        }
    };
    let claims = || vec![claim("c1", 0.8), claim("c2", 0.4)];
    let passages = || vec![source("s1", 0.5)];
    let forward = fused(vec![claims(), passages()], &EVEN, fold);
    let backward = fused(vec![passages(), claims()], &EVEN, fold);
    assert_eq!(ids(&forward), ["c1", "c2"]);
    assert_eq!(forward[0].lists, [0, 1]);
    assert_eq!(ids(&backward), ids(&forward));
}

#[test]
fn an_item_that_is_folded_hosts_nothing() {
    let fold = |lead: &Lead| match lead.id {
        "s1" => vec!["c1".to_string()],
        "c1" => vec!["c2".to_string()],
        _ => Vec::new(),
    };
    let found = fused(
        vec![vec![claim("c1", 0.5), claim("c2", 0.4), source("s1", 0.9)]],
        &EVEN,
        fold,
    );
    assert_eq!(ids(&found), ["s1", "c2"]);
}

#[test]
fn returns_nothing_for_no_lists_and_for_empty_lists() {
    assert!(fused(Vec::new(), &[], no_fold).is_empty());
    assert!(fused(vec![Vec::new(), Vec::new()], &EVEN, no_fold).is_empty());
}

#[test]
fn keys_compare_by_utf16_units_as_javascript_does() {
    assert!(utf16_order("\u{ffff}", "\u{10000}").is_gt());
    assert!("\u{ffff}" < "\u{10000}");
}

/// A score that is not a number takes no part in the order of the others: before, it compared
/// equal to every score, so the keys decided and a 0.1 stayed above a 0.9.
#[test]
fn a_score_that_is_not_a_number_leaves_the_others_in_score_order() {
    let found = fused(
        vec![vec![claim("a", 0.1), claim("b", f64::NAN), claim("c", 0.9)]],
        &EVEN,
        no_fold,
    );
    let finite: Vec<&str> = ids(&found).into_iter().filter(|id| *id != "b").collect();
    assert_eq!(finite, ["c", "a"]);
    assert_eq!(found.len(), 3);
}
