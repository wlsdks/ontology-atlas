//! T23: no module of the app crate reaches itself through others, so each can leave for a crate once
//! those below it have. A function that `lib.rs` defines itself and a module calls as `crate::name()`
//! hides the edge behind it from this rule and from R11; none does today.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

type Graph<'a> = BTreeMap<&'a str, BTreeSet<&'a str>>;

/// The shortest way from a module back to itself along `edges` (`from -> to`), each module named, and
/// how many modules have one.
pub fn offence(edges: &BTreeSet<String>) -> Option<String> {
    let mut graph = Graph::new();
    for (from, to) in edges.iter().filter_map(|edge| edge.split_once(" -> ")) {
        graph.entry(from).or_default().insert(to);
    }
    let cycles: Vec<Vec<&str>> = graph
        .keys()
        .filter_map(|module| shortest_way_back(&graph, module))
        .collect();
    let shortest = cycles.iter().min_by_key(|cycle| cycle.len())?;
    Some(format!(
        "[T23] {} modules of the app crate stand in a cycle, the shortest `{}`: move what one of them \
         borrows down to where its meaning is, or let the root pass it in",
        cycles.len(),
        shortest.join(" -> ")
    ))
}

fn shortest_way_back<'a>(graph: &Graph<'a>, start: &'a str) -> Option<Vec<&'a str>> {
    let mut reached_from: BTreeMap<&str, &str> = BTreeMap::new();
    let mut queue = VecDeque::from([start]);
    while let Some(module) = queue.pop_front() {
        for &next in graph.get(module).into_iter().flatten() {
            if next == start {
                let mut way = vec![start];
                let mut at = module;
                while at != start {
                    way.push(at);
                    at = reached_from.get(at)?;
                }
                way.push(start);
                way.reverse();
                return Some(way);
            }
            if !reached_from.contains_key(next) {
                reached_from.insert(next, module);
                queue.push_back(next);
            }
        }
    }
    None
}
