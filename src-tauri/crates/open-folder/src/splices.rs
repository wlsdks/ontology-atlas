//! What turns one list into another, as the runs that give way.

use std::collections::HashMap;
use std::sync::Arc;

use crate::message::Splice;

/// The splices that turn `held` into `next`. Every row both lists have in the same order stays,
/// whatever moved around it, so one row moved is two splices. O(held + next) when only a run
/// changed, plus O(w log w) over the `w` rows between the first and the last change. Rows are the
/// same when they are one row or equal; `key_of` only finds the row to compare, so a key two rows
/// share costs a longer answer, never a wrong one.
pub(crate) fn splices_between<Row: ?Sized + PartialEq>(
    held: &[Arc<Row>],
    next: &[Arc<Row>],
    key_of: impl for<'a> Fn(&'a Row) -> RowKey<'a>,
) -> Vec<Splice<Row>> {
    let same = |(left, right): (&Arc<Row>, &Arc<Row>)| Arc::ptr_eq(left, right) || left == right;
    let start = held.iter().zip(next).take_while(|pair| same(*pair)).count();
    let (held_rest, next_rest) = (
        held.get(start..).unwrap_or_default(),
        next.get(start..).unwrap_or_default(),
    );
    let kept_end = held_rest
        .iter()
        .rev()
        .zip(next_rest.iter().rev())
        .take_while(|pair| same(*pair))
        .count();
    let held_run = held_rest
        .get(..held_rest.len() - kept_end)
        .unwrap_or_default();
    let next_run = next_rest
        .get(..next_rest.len() - kept_end)
        .unwrap_or_default();
    if held_run.is_empty() && next_run.is_empty() {
        return Vec::new();
    }

    let mut matches: Vec<(usize, usize)> = Vec::new();
    if !held_run.is_empty() && !next_run.is_empty() {
        let held_at: HashMap<RowKey<'_>, usize> = held_run
            .iter()
            .enumerate()
            .map(|(at, row)| (key_of(row), at))
            .collect();
        for (at, row) in next_run.iter().enumerate() {
            if let Some(&found) = held_at.get(&key_of(row))
                && held_run.get(found).is_some_and(|held| same((held, row)))
            {
                matches.push((found, at));
            }
        }
    }

    let mut splices = Vec::new();
    let (mut held_from, mut next_from) = (0, 0);
    let ends = (held_run.len(), next_run.len());
    for (held_kept, next_kept) in longest_rising(&matches).into_iter().chain([ends]) {
        if held_kept > held_from || next_kept > next_from {
            splices.push(Splice {
                position: position(start + held_from),
                removed: position(held_kept - held_from),
                rows: next_run
                    .get(next_from..next_kept)
                    .unwrap_or_default()
                    .to_vec(),
            });
        }
        held_from = held_kept + 1;
        next_from = next_kept + 1;
    }
    splices
}

/// What a list finds a row again by.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum RowKey<'a> {
    Name(&'a str),
    Relation(&'a str, crate::rows::RelationType, &'a str),
}

/// A walk lists at most 100,000 files, so no list's length passes a `u32`.
pub(crate) fn position(at: usize) -> u32 {
    u32::try_from(at).unwrap_or(u32::MAX)
}

/// The most pairs whose first numbers rise strictly, in order (patience sorting), O(n log n).
fn longest_rising(pairs: &[(usize, usize)]) -> Vec<(usize, usize)> {
    // Per length, the index of the pair that ends such a run lowest, and the value it ends on.
    let mut ends: Vec<(usize, usize)> = Vec::new();
    let mut before: Vec<Option<usize>> = Vec::with_capacity(pairs.len());
    for (at, &(value, _)) in pairs.iter().enumerate() {
        let length = ends.partition_point(|(_, end)| *end < value);
        before.push(
            length
                .checked_sub(1)
                .and_then(|shorter| ends.get(shorter))
                .map(|(index, _)| *index),
        );
        match ends.get_mut(length) {
            Some(end) => *end = (at, value),
            None => ends.push((at, value)),
        }
    }
    let mut rising = Vec::with_capacity(ends.len());
    let mut next = ends.last().map(|(index, _)| *index);
    while let Some(at) = next {
        rising.extend(pairs.get(at).copied());
        next = before.get(at).copied().flatten();
    }
    rising.reverse();
    rising
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows(text: &str) -> Vec<Arc<str>> {
        text.split_whitespace().map(Arc::from).collect()
    }

    fn between(held: &str, next: &str) -> Vec<(u32, u32, String)> {
        splices_between(&rows(held), &rows(next), |row| RowKey::Name(row))
            .iter()
            .map(|splice| (splice.position, splice.removed, splice.rows.join(" ")))
            .collect()
    }

    #[test]
    fn only_the_runs_that_changed_are_named() {
        let run = |position, removed, rows: &str| (position, removed, rows.to_string());
        assert_eq!(between("a b c", "a b c"), []);
        assert_eq!(between("a b c d", "a x c d"), [run(1, 1, "x")]);
        assert_eq!(between("", "a b"), [run(0, 0, "a b")]);
        assert_eq!(between("a b c", ""), [run(0, 3, "")]);
        assert_eq!(
            between("a b c d e f", "x b c e f y"),
            [run(0, 1, "x"), run(3, 1, ""), run(6, 0, "y")]
        );
        // `a` moved to the end: two splices, whatever lies between.
        assert_eq!(
            between("a b c d", "b c d a"),
            [run(0, 1, ""), run(4, 0, "a")]
        );
    }
}
