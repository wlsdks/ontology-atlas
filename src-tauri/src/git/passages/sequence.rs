//! Which items of two lists stay, by Myers' shortest edit ("An O(ND) Difference Algorithm and Its
//! Variations", 1986).

/// Edits past this leave the middle unmatched: its time grows with the list times the edits, and
/// two lists this far apart have no words worth keeping.
const MAX_EDITS: usize = 1_000;

/// The pairs of equal items a shortest edit keeps, both sides ascending. O((a + b) · d) time and
/// O(d²) memory for d edits, with d at most [`MAX_EDITS`].
pub(super) fn kept_pairs(old: &[u32], new: &[u32]) -> Vec<(usize, usize)> {
    let prefix = old.iter().zip(new).take_while(|(a, b)| a == b).count();
    let old_rest = old.get(prefix..).unwrap_or_default();
    let new_rest = new.get(prefix..).unwrap_or_default();
    let suffix = old_rest
        .iter()
        .rev()
        .zip(new_rest.iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let old_middle = old_rest.get(..old_rest.len() - suffix).unwrap_or_default();
    let new_middle = new_rest.get(..new_rest.len() - suffix).unwrap_or_default();

    let mut pairs: Vec<(usize, usize)> = (0..prefix).map(|at| (at, at)).collect();
    pairs.extend(
        shortest_edit(old_middle, new_middle)
            .into_iter()
            .map(|(a, b)| (a + prefix, b + prefix)),
    );
    let old_tail = prefix + old_middle.len();
    let new_tail = prefix + new_middle.len();
    pairs.extend((0..suffix).map(|at| (old_tail + at, new_tail + at)));
    pairs
}

/// How far each diagonal `old - new` reaches in `old`, for the diagonals `-edits..=edits`.
#[derive(Clone)]
struct Reach {
    edits: isize,
    furthest: Vec<isize>,
}

impl Reach {
    fn new(edits: usize) -> Self {
        Self {
            edits: edits.cast_signed(),
            furthest: vec![-1; 2 * edits + 1],
        }
    }

    /// `-1` for a diagonal not reached yet.
    fn at(&self, diagonal: isize) -> isize {
        usize::try_from(diagonal + self.edits)
            .ok()
            .and_then(|slot| self.furthest.get(slot))
            .copied()
            .unwrap_or(-1)
    }

    fn set(&mut self, diagonal: isize, old_at: isize) {
        if let Some(slot) = usize::try_from(diagonal + self.edits)
            .ok()
            .and_then(|slot| self.furthest.get_mut(slot))
        {
            *slot = old_at;
        }
    }

    /// Where the next edit lands on `diagonal`: one new item in, or one old item out.
    fn step_onto(&self, diagonal: isize) -> isize {
        let after_added = self.at(diagonal + 1);
        let after_removed = self.at(diagonal - 1) + 1;
        after_added.max(if self.at(diagonal - 1) < 0 {
            -1
        } else {
            after_removed
        })
    }
}

fn shortest_edit(old: &[u32], new: &[u32]) -> Vec<(usize, usize)> {
    if old.is_empty() || new.is_empty() {
        return Vec::new();
    }
    let (old_end, new_end) = (old.len().cast_signed(), new.len().cast_signed());
    let same = |old_at: isize, new_at: isize| {
        let item = |list: &[u32], at: isize| {
            usize::try_from(at)
                .ok()
                .and_then(|at| list.get(at))
                .copied()
        };
        item(old, old_at).is_some_and(|value| item(new, new_at) == Some(value))
    };
    let mut rounds: Vec<Reach> = Vec::new();
    for edits in 0..=MAX_EDITS.min(old.len() + new.len()) {
        let mut reach = Reach::new(edits);
        let span = edits.cast_signed();
        for diagonal in (-span..=span).step_by(2) {
            let mut old_at = match rounds.last() {
                Some(last) => last.step_onto(diagonal),
                None => 0,
            };
            if old_at < 0 || old_at > old_end || old_at - diagonal > new_end {
                continue;
            }
            while same(old_at, old_at - diagonal) {
                old_at += 1;
            }
            reach.set(diagonal, old_at);
        }
        let arrived = reach.at(old_end - new_end) >= old_end;
        rounds.push(reach);
        if arrived {
            return walk_back(&rounds, old_end, old_end - new_end);
        }
    }
    Vec::new()
}

fn walk_back(rounds: &[Reach], old_end: isize, end_diagonal: isize) -> Vec<(usize, usize)> {
    let mut pairs = Vec::new();
    let (mut old_at, mut diagonal) = (old_end, end_diagonal);
    for (edits, _) in rounds.iter().enumerate().rev() {
        let before = edits.checked_sub(1).and_then(|last| rounds.get(last));
        let started = before.map_or(0, |last| last.step_onto(diagonal));
        while old_at > started {
            old_at -= 1;
            pairs.push((old_at.cast_unsigned(), (old_at - diagonal).cast_unsigned()));
        }
        if let Some(last) = before {
            if last.at(diagonal + 1) == started {
                diagonal += 1;
            } else {
                diagonal -= 1;
                old_at -= 1;
            }
        }
    }
    pairs.reverse();
    pairs
}
