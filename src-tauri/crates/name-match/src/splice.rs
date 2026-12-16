//! A list changed in runs: what was there before stays shared, so a new revision of a folder costs
//! one pointer for each item that did not change.

/// A run of a list that gives way to another: `removed` items from `position` on leave, and
/// `added` new ones take their place. Splices are in order and never overlap, and every position
/// is the list's own from before any of them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Splice {
    pub position: usize,
    pub removed: usize,
    pub added: usize,
}

impl Splice {
    /// One past the last item that leaves.
    fn end(self) -> usize {
        self.position.saturating_add(self.removed)
    }
}

/// `items` after every splice, taking the new items from `added` in order. O(items + added).
pub(crate) fn spliced<T: Clone>(items: &[T], splices: &[Splice], added: Vec<T>) -> Vec<T> {
    let removed: usize = splices.iter().map(|splice| splice.removed).sum();
    let mut result = Vec::with_capacity(items.len().saturating_sub(removed) + added.len());
    let mut added = added.into_iter();
    let mut kept_from = 0;
    for splice in splices {
        result.extend_from_slice(items.get(kept_from..splice.position).unwrap_or_default());
        result.extend(added.by_ref().take(splice.added));
        kept_from = splice.end();
    }
    result.extend_from_slice(items.get(kept_from..).unwrap_or_default());
    result
}

/// The items that leave, in order.
pub(crate) fn leaving<'a, T>(
    items: &'a [T],
    splices: &'a [Splice],
) -> impl Iterator<Item = &'a T> + 'a {
    splices.iter().flat_map(|splice| {
        items
            .get(splice.position..splice.end())
            .unwrap_or_default()
            .iter()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn splice(position: usize, removed: usize, added: usize) -> Splice {
        Splice {
            position,
            removed,
            added,
        }
    }

    #[test]
    fn runs_leave_and_arrive_at_the_positions_they_held() {
        let items = ["a", "b", "c", "d"];
        let splices = [splice(0, 0, 1), splice(1, 2, 1), splice(4, 0, 2)];
        assert_eq!(
            spliced(&items, &splices, vec!["0", "x", "y", "z"]),
            ["0", "a", "x", "d", "y", "z"]
        );
        assert_eq!(leaving(&items, &splices).collect::<Vec<_>>(), [&"b", &"c"]);
        assert_eq!(spliced(&items, &[], Vec::new()), items);
        assert_eq!(spliced(&items, &[splice(0, 4, 0)], Vec::new()), [""; 0]);
    }
}
