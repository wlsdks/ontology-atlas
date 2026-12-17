//! Score fusion of ranked lists, and the order JavaScript gives strings with `<`.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

/// An item a list holds and how strongly that list holds it, from 0 to 1.
#[derive(Debug, Clone)]
pub struct ScoredItem<T> {
    pub item: T,
    pub score: f64,
}

/// One item of the fused list and the lists that held it, ascending.
#[derive(Debug, Clone)]
pub struct FusedItem<T> {
    pub item: T,
    pub lists: Vec<usize>,
}

/// `a < b` on JavaScript strings: UTF-16 code units, not code points.
pub(super) fn utf16_order(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

struct Entry<T> {
    key: String,
    item: T,
    /// Each list's best score for the item, in the order the lists first held it.
    scores: Vec<(usize, f64)>,
    score: f64,
    folded: bool,
}

fn hold(scores: &mut Vec<(usize, f64)>, list: usize, score: f64) {
    match scores.iter_mut().find(|(held, _)| *held == list) {
        Some((_, best)) => *best = best.max(score),
        None => scores.push((list, score)),
    }
}

/// Summed smallest first, so the same contributions give the same float whichever list came first.
fn total(scores: &[(usize, f64)], weights: &[f64]) -> f64 {
    let mut parts: Vec<f64> = scores
        .iter()
        .map(|&(list, score)| weights.get(list).copied().unwrap_or(0.0) * score)
        .collect();
    parts.sort_by(f64::total_cmp);
    parts.into_iter().fold(0.0, |sum, part| sum + part)
}

/// Score fusion of lists of items. An item's score is the sum over the lists that hold it of the
/// list's weight times the item's score there (its best, when a list repeats it); equal scores fall
/// to `tie_break`, then to the key, so the order is total and does not depend on the order of the
/// input lists. An item is matched across lists by its key, and the copy from the first list that
/// holds it is returned.
///
/// `fold_into` names, for an item, the keys of items it belongs under. When one of them is in the
/// result, the item is dropped and the host takes, list by list, the better of its own score and
/// the item's (the best-scoring host, then the lowest key), so folding never lowers a host. An
/// item that is folded hosts nothing.
///
/// O(N log N) for N items across all lists, plus the candidates `fold_into` returns.
pub fn fuse_scored_lists<T>(
    lists: Vec<Vec<ScoredItem<T>>>,
    weights: &[f64],
    key: impl Fn(&T) -> String,
    tie_break: impl Fn(&T, &T) -> Ordering,
    fold_into: impl Fn(&T) -> Vec<String>,
) -> Vec<FusedItem<T>> {
    let mut entries: Vec<Entry<T>> = Vec::new();
    let mut by_key: HashMap<String, usize> = HashMap::new();
    for (list, items) in lists.into_iter().enumerate() {
        for ScoredItem { item, score } in items {
            let id = key(&item);
            let at = *by_key.entry(id.clone()).or_insert_with(|| {
                entries.push(Entry {
                    key: id,
                    item,
                    scores: Vec::new(),
                    score: 0.0,
                    folded: false,
                });
                entries.len() - 1
            });
            if let Some(entry) = entries.get_mut(at) {
                hold(&mut entry.scores, list, score);
            }
        }
    }
    for entry in &mut entries {
        entry.score = total(&entry.scores, weights);
    }
    let mut moves: Vec<(usize, usize)> = Vec::new();
    for (at, entry) in entries.iter().enumerate() {
        let mut host: Option<&Entry<T>> = None;
        let mut host_at = 0;
        for id in fold_into(&entry.item) {
            let Some((candidate_at, candidate)) = by_key
                .get(&id)
                .filter(|_| id != entry.key)
                .and_then(|&candidate_at| Some((candidate_at, entries.get(candidate_at)?)))
            else {
                continue;
            };
            let better = host.is_none_or(|held| {
                candidate.score > held.score
                    || (candidate.score == held.score
                        && utf16_order(&candidate.key, &held.key).is_lt())
            });
            if better {
                host = Some(candidate);
                host_at = candidate_at;
            }
        }
        if host.is_some() {
            moves.push((at, host_at));
        }
    }
    let movers: HashSet<usize> = moves.iter().map(|&(at, _)| at).collect();
    for (at, host) in moves {
        if movers.contains(&host) {
            continue;
        }
        let Some(moved) = entries.get_mut(at) else {
            continue;
        };
        moved.folded = true;
        let scores = std::mem::take(&mut moved.scores);
        if let Some(host) = entries.get_mut(host) {
            for (list, score) in scores {
                hold(&mut host.scores, list, score);
            }
        }
    }
    let mut fused: Vec<Entry<T>> = entries.into_iter().filter(|entry| !entry.folded).collect();
    for entry in &mut fused {
        entry.score = total(&entry.scores, weights);
    }
    fused.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(Ordering::Equal)
            .then_with(|| tie_break(&a.item, &b.item))
            .then_with(|| utf16_order(&a.key, &b.key))
    });
    fused
        .into_iter()
        .map(|entry| {
            let mut lists: Vec<usize> = entry.scores.iter().map(|&(list, _)| list).collect();
            lists.sort_unstable();
            FusedItem {
                item: entry.item,
                lists,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests;
