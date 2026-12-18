//! What a list became since the page was last told of it.

use std::collections::HashSet;
use std::sync::Arc;

use open_folder::Splice;

/// A row and the name it keeps while its contents change.
pub(super) trait Named {
    fn name(&self) -> &str;
}

/// The runs that turn `before` into `after`. A row that says the same is the one held before, so
/// nothing is held twice. One comparison per row, and one set of names when a row left or arrived;
/// rows that changed places are sent again from the first of them on.
pub(super) fn splices<Row: Named + PartialEq>(
    before: &[Arc<Row>],
    after: &mut [Arc<Row>],
) -> Vec<Splice<Row>> {
    let mut runs = Runs(Vec::new());
    let mut names: Option<[HashSet<Arc<str>>; 2]> = None;
    let (mut left, mut right) = (0, 0);
    while left < before.len() || right < after.len() {
        let held = before.get(left);
        if let (Some(held), Some(row)) = (held, after.get_mut(right))
            && held.name() == row.name()
        {
            if **held == **row {
                *row = Arc::clone(held);
            } else {
                runs.change(left, 1, [Arc::clone(row)]);
            }
            left += 1;
            right += 1;
            continue;
        }
        let [held_names, next_names] =
            names.get_or_insert_with(|| [names_of(before), names_of(after)]);
        if held.is_some_and(|held| !next_names.contains(held.name())) {
            runs.change(left, 1, []);
            left += 1;
            continue;
        }
        match after.get(right) {
            Some(row) if !held_names.contains(row.name()) => {
                runs.change(left, 0, [Arc::clone(row)]);
                right += 1;
            }
            _ => {
                let rest = after.get(right..).unwrap_or_default();
                runs.change(left, before.len() - left, rest.iter().cloned());
                break;
            }
        }
    }
    runs.0
}

fn names_of<Row: Named>(rows: &[Arc<Row>]) -> HashSet<Arc<str>> {
    rows.iter().map(|row| row.name().into()).collect()
}

struct Runs<Row>(Vec<Splice<Row>>);

impl<Row> Runs<Row> {
    /// `removed` rows from `position` on give way to `rows`, joined to a run that ends there.
    fn change(
        &mut self,
        position: usize,
        removed: usize,
        rows: impl IntoIterator<Item = Arc<Row>>,
    ) {
        let position = count(position);
        let removed = count(removed);
        match self.0.last_mut() {
            Some(run) if run.position + run.removed == position => {
                run.removed += removed;
                run.rows.extend(rows);
            }
            _ => self.0.push(Splice {
                position,
                removed,
                rows: rows.into_iter().collect(),
            }),
        }
    }
}

/// No folder lists more than a `u32` counts.
pub(super) fn count(items: usize) -> u32 {
    u32::try_from(items).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Debug, PartialEq)]
    struct Row(&'static str, u32);

    impl Named for Row {
        fn name(&self) -> &str {
            self.0
        }
    }

    fn list(rows: &[(&'static str, u32)]) -> Vec<Arc<Row>> {
        rows.iter()
            .map(|&(name, says)| Arc::new(Row(name, says)))
            .collect()
    }

    fn applied(before: &[Arc<Row>], splices: &[Splice<Row>]) -> Vec<Arc<Row>> {
        let mut next = Vec::new();
        let mut from = 0;
        for splice in splices {
            let at = splice.position as usize;
            next.extend(before[from..at].iter().cloned());
            next.extend(splice.rows.iter().cloned());
            from = at + splice.removed as usize;
        }
        next.extend(before[from..].iter().cloned());
        next
    }

    /// Every pair of short lists over four names, each row saying one of two things, in two orders.
    #[test]
    fn the_runs_make_the_new_list_of_the_old_one() {
        let mut lists = Vec::new();
        for at in 0..625_u32 {
            let mut rest = at;
            let mut rows = Vec::new();
            for name in ["a", "b", "c", "d"] {
                match rest % 5 {
                    0 => {}
                    says @ 1..=2 => rows.push((name, says)),
                    says => rows.insert(0, (name, says - 2)),
                }
                rest /= 5;
            }
            lists.push(rows);
        }
        for before in lists.iter().step_by(3) {
            for after in &lists {
                let held = list(before);
                let mut next = list(after);
                let runs = splices(&held, &mut next);
                assert_eq!(applied(&held, &runs), next, "{before:?} to {after:?}");
                assert!(before != after || runs.is_empty());
            }
        }
    }

    #[test]
    fn a_row_that_says_the_same_is_not_sent_and_stays_the_one_held() {
        let held = list(&[("a", 1), ("b", 1), ("c", 1)]);
        let mut next = list(&[("a", 1), ("new", 1), ("b", 2), ("c", 1)]);
        let runs = splices(&held, &mut next);
        let [run] = runs.as_slice() else {
            panic!("one run, not {runs:?}");
        };
        assert_eq!((run.position, run.removed, run.rows.len()), (1, 1, 2));
        assert!(Arc::ptr_eq(&held[0], &next[0]) && Arc::ptr_eq(&held[2], &next[3]));
    }
}
