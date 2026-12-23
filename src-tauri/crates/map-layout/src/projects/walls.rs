//! What a map draws, as boxes filed by the cells they cover, so what stands near a place is read
//! without asking every box of the folder.

use std::collections::HashMap;

use crate::Bounds;

/// A box over more cells than this is kept apart and tested by every question, and a question over
/// more reads every box.
const CELLS_MOST: i64 = 256;

pub(super) struct Walls {
    cell: f64,
    /// Each box with what the caller files it under.
    boxes: Vec<(usize, Bounds)>,
    at: HashMap<(i64, i64), Vec<usize>>,
    broad: Vec<usize>,
}

/// Whether two boxes overlap; two that only touch do not.
fn meet(a: Bounds, b: Bounds) -> bool {
    a.min_x < b.max_x && a.max_x > b.min_x && a.min_y < b.max_y && a.max_y > b.min_y
}

impl Walls {
    pub(super) fn new(cell: f64) -> Self {
        Self {
            cell,
            boxes: Vec::new(),
            at: HashMap::new(),
            broad: Vec::new(),
        }
    }

    /// The cells from the first corner's to the last's, `None` where they are too many.
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a cast past the range saturates, and a box out there covers too many cells or one"
    )]
    fn cells(&self, b: Bounds) -> Option<(i64, i64, i64, i64)> {
        let of = |v: f64| (v / self.cell).floor() as i64;
        let (x0, x1, y0, y1) = (of(b.min_x), of(b.max_x), of(b.min_y), of(b.max_y));
        let across = x1.saturating_sub(x0).saturating_add(1);
        let down = y1.saturating_sub(y0).saturating_add(1);
        (across.saturating_mul(down) <= CELLS_MOST).then_some((x0, x1, y0, y1))
    }

    /// O(cells `b` covers).
    pub(super) fn file(&mut self, under: usize, b: Bounds) {
        #[cfg(test)]
        super::tests::FILED.with(|count| count.set(count.get() + 1));
        let k = self.boxes.len();
        self.boxes.push((under, b));
        let Some((x0, x1, y0, y1)) = self.cells(b) else {
            self.broad.push(k);
            return;
        };
        for x in x0..=x1 {
            for y in y0..=y1 {
                self.at.entry((x, y)).or_default().push(k);
            }
        }
    }

    /// The boxes that overlap `b`, one in several of its cells more than once. O(boxes in the cells
    /// of `b`).
    pub(super) fn over(&self, b: Bounds) -> impl Iterator<Item = (usize, Bounds)> {
        self.places(b)
            .filter_map(|k| {
                #[cfg(test)]
                super::tests::READ.with(|count| count.set(count.get() + 1));
                self.boxes.get(k).copied()
            })
            .filter(move |&(_, one)| meet(one, b))
    }

    /// Where the boxes in the cells of `b` are filed.
    fn places(&self, b: Bounds) -> impl Iterator<Item = usize> {
        let cells = self.cells(b);
        let every = (cells.is_none()).then_some(0..self.boxes.len());
        let filed = cells.into_iter().flat_map(|(x0, x1, y0, y1)| {
            (x0..=x1).flat_map(move |x| (y0..=y1).map(move |y| (x, y)))
        });
        let broad = self.broad.iter().filter(move |_| cells.is_some());
        (every.into_iter().flatten())
            .chain(broad.copied())
            .chain(filed.filter_map(|at| self.at.get(&at)).flatten().copied())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_question_answers_what_reading_every_box_would() {
        let mut seed = 3_u64;
        let mut lot = |most: f64| {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            (seed >> 40) as f64 / 16_777_216.0 * most
        };
        let mut one = |most: f64| {
            let (x, y) = (lot(4000.0) - 2000.0, lot(4000.0) - 2000.0);
            Bounds {
                min_x: x,
                min_y: y,
                max_x: x + lot(most),
                max_y: y + lot(most),
            }
        };
        let mut walls = Walls::new(100.0);
        for k in 0..300 {
            // One in ten covers too many cells to be filed in each.
            walls.file(k, one(if k % 10 == 0 { 3500.0 } else { 200.0 }));
        }
        for k in 0..200 {
            let asked = one(if k % 10 == 0 { 4000.0 } else { 300.0 });
            let every: Vec<_> = (walls.boxes.iter().copied())
                .filter(|&(_, b)| meet(b, asked))
                .collect();
            let mut found: Vec<_> = walls.over(asked).collect();
            found.sort_by_key(|&(k, _)| k);
            found.dedup_by_key(|&mut (k, _)| k);
            assert_eq!(found, every);
        }
    }
}
