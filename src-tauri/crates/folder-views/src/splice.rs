/// A run of a list that gives way: `removed` rows from `position` on leave and `rows` take their
/// place. Splices come in order and never overlap, and every position is the list's own from before
/// any of them; two at one position insert one after the other.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Splice<Row> {
    pub position: usize,
    pub removed: usize,
    pub rows: Vec<Row>,
}

impl<Row> Splice<Row> {
    pub(crate) fn map<Other>(self, row: impl FnMut(Row) -> Other) -> Splice<Other> {
        Splice {
            position: self.position,
            removed: self.removed,
            rows: self.rows.into_iter().map(row).collect(),
        }
    }
}

/// Changes `items` and answers the rows that left. O(changed) when every run keeps its length, else
/// one move per item.
pub(crate) fn apply<Row>(items: &mut Vec<Row>, splices: Vec<Splice<Row>>) -> Vec<Row> {
    let mut left = Vec::with_capacity(splices.iter().map(|splice| splice.removed).sum());
    if splices
        .iter()
        .all(|splice| splice.removed == splice.rows.len())
    {
        for splice in splices {
            let held = items.iter_mut().skip(splice.position);
            left.extend(
                held.zip(splice.rows)
                    .map(|(held, row)| std::mem::replace(held, row)),
            );
        }
        return left;
    }
    let added: usize = splices.iter().map(|splice| splice.rows.len()).sum();
    let mut kept = Vec::with_capacity(items.len() + added);
    let mut rest = std::mem::take(items).into_iter();
    let mut read = 0;
    for splice in splices {
        kept.extend(rest.by_ref().take(splice.position.saturating_sub(read)));
        left.extend(rest.by_ref().take(splice.removed));
        read = splice.position + splice.removed;
        kept.extend(splice.rows);
    }
    kept.extend(rest);
    *items = kept;
    left
}

#[cfg(test)]
mod tests {
    use super::*;

    fn splice(position: usize, removed: usize, rows: &[char]) -> Splice<char> {
        Splice {
            position,
            removed,
            rows: rows.to_vec(),
        }
    }

    #[test]
    fn runs_leave_and_arrive_at_the_positions_they_held() {
        let mut items = vec!['a', 'b', 'c', 'd'];
        let left = apply(
            &mut items,
            vec![
                splice(0, 0, &['0']),
                splice(1, 2, &['x']),
                splice(4, 0, &['y']),
                splice(4, 0, &['z']),
            ],
        );
        assert_eq!(items, ['0', 'a', 'x', 'd', 'y', 'z']);
        assert_eq!(left, ['b', 'c']);
    }

    #[test]
    fn runs_of_the_same_length_are_replaced_where_they_lie() {
        let mut items = vec!['a', 'b', 'c', 'd'];
        let left = apply(
            &mut items,
            vec![splice(1, 1, &['x']), splice(2, 2, &['y', 'z'])],
        );
        assert_eq!(items, ['a', 'x', 'y', 'z']);
        assert_eq!(left, ['b', 'c', 'd']);
    }
}
