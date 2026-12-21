use std::collections::BTreeMap;

use super::super::{Link, LinkKind};
use super::coupling_groups;
use crate::concept_graph::ConceptKind;

/// Each id's community, called by the first id in it, so two orders of one graph compare.
fn groups<'a>(ids: &[&'a str], links: &[(&str, &str)]) -> BTreeMap<&'a str, &'a str> {
    let at = |id: &str| ids.iter().position(|&known| known == id).unwrap();
    let concepts: Vec<_> = ids.iter().map(|&id| (id, ConceptKind::Element)).collect();
    let links: Vec<Link> = links
        .iter()
        .map(|(a, b)| Link {
            from: at(a),
            to: at(b),
            kind: LinkKind::Other,
        })
        .collect();
    let group = coupling_groups(&concepts, &links);
    let first = |of: usize| {
        let members = ids.iter().zip(&group).filter(|&(_, &g)| g == of);
        members.map(|(&id, _)| id).min().unwrap()
    };
    ids.iter()
        .zip(&group)
        .map(|(&id, &g)| (id, first(g)))
        .collect()
}

const IDS: [&str; 7] = ["a", "b", "c", "d", "e", "f", "isolated"];
const LINKS: [(&str, &str); 7] = [
    ("a", "b"),
    ("a", "c"),
    ("b", "c"),
    ("d", "e"),
    ("d", "f"),
    ("e", "f"),
    ("c", "d"),
];

#[test]
fn two_dense_neighbourhoods_stay_distinct_across_their_single_bridge() {
    let found = groups(&IDS, &LINKS);
    let wanted = ["a", "a", "a", "d", "d", "d", "isolated"];
    assert_eq!(found.into_values().collect::<Vec<_>>(), wanted);
}

#[test]
fn a_graph_read_in_another_order_or_stated_both_ways_groups_the_same() {
    let mut ids = IDS;
    ids.reverse();
    let both = LINKS.iter().rev().flat_map(|&(a, b)| [(a, b), (b, a)]);
    assert_eq!(
        groups(&ids, &both.collect::<Vec<_>>()),
        groups(&IDS, &LINKS)
    );

    let names: Vec<String> = (0..20).map(|i| format!("node-{i:02}")).collect();
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let backward: Vec<&str> = names.iter().rev().copied().collect();
    for fixture in 0..12 {
        let mut links = Vec::new();
        for i in 0..names.len() {
            for j in i + 1..names.len() {
                if (i * 17 + j * 31 + fixture * 13) % 17 < 3 {
                    links.push((names[i], names[j]));
                }
            }
        }
        let forward = groups(&names, &links);
        links.reverse();
        assert_eq!(groups(&backward, &links), forward, "graph {fixture}");
    }
}

#[test]
fn concepts_nothing_relates_stand_alone() {
    assert_eq!(
        groups(&["one", "two"], &[])
            .into_values()
            .collect::<Vec<_>>(),
        ["one", "two"]
    );
    assert!(coupling_groups(&[], &[]).is_empty());
}
