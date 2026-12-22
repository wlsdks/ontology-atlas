//! Where a plan's plates and dots stand in a field of one size: a squarified treemap over the
//! planned file counts, and in each folder drawn whole a grid of dots. Every number but the
//! glyph widths is the Build sheet's of `docs/specs/2026-12-22-work-monitor.md`.

use std::ops::Range;

use answer_format::number::of_count;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;

use super::plan::{Cell, Inside, Plan};
use super::{FieldFolder, FieldLeaf, FolderKind};

const FILES_PER_DOT: [u32; 4] = [1, 2, 4, 8];
/// Under this median distance between dots, one dot stands for more files.
const LEAST_MEDIAN_PITCH_PX: f64 = 3.0;
const ROOT_INSET_PX: f64 = 4.0;
const INNER_INSET_PX: f64 = 2.0;
/// A plate reaches this far past what it holds.
const PLATE_EDGE_PX: f64 = 2.0;
const ROOT_NAME_PX: f64 = 24.0;
const ROOT_NAME_OVER_PX: f64 = 44.0;
const SECOND_NAME_PX: f64 = 17.0;
const SECOND_NAME_OVER_PX: f64 = 46.0;
/// About the width of a letter in a second plate's name, and of a wide one such as Hangul.
const LETTER_PX: f64 = 6.0;
const WIDE_LETTER_PX: f64 = 12.0;
const NAME_PADDING_PX: f64 = 8.0;
const GRID_PADDING_PX: f64 = 2.0;
const GRID_PADDING_OF_FEW_PX: f64 = 6.0;
/// Positions and boxes are sent in this part of a px.
const STEPS_PER_PX: f64 = 16.0;
const HOLE: [u16; 2] = [u16::MAX; 2];

#[derive(Default)]
pub(super) struct Drawing {
    pub(super) files_per_dot: u32,
    pub(super) folders: Vec<FieldFolder>,
    pub(super) leaves: Vec<FieldLeaf>,
    pub(super) positions: String,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Area {
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) w: f64,
    pub(super) h: f64,
}

impl Area {
    /// Never past its own edges: in an area narrower than its insets they shrink to leave 1 px.
    fn inset(self, left: f64, top: f64, right: f64, bottom: f64) -> Self {
        let fitting = |before: f64, after: f64, length: f64| {
            let share = ((length - 1.0).max(0.0) / (before + after)).min(1.0);
            if before + after > 0.0 {
                (before * share, length - (before + after) * share)
            } else {
                (before, length - before - after)
            }
        };
        let (left, w) = fitting(left, right, self.w);
        let (top, h) = fitting(top, bottom, self.h);
        Self {
            x: self.x + left,
            y: self.y + top,
            w,
            h,
        }
    }

    fn inset_all(self, by: f64) -> Self {
        self.inset(by, by, by, by)
    }
}

struct Plate {
    area: Area,
    name: String,
    path: String,
    kind: FolderKind,
    level: u8,
    grids: Range<usize>,
}

/// The plates drawn and the area of each of the plan's grids, in its order.
#[derive(Default)]
struct Boxes {
    plates: Vec<Plate>,
    grids: Vec<Area>,
}

#[cfg(test)]
thread_local! {
    /// How many times this thread laid a field out.
    pub(super) static DRAWN: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// O(folders log folders + slots).
pub(super) fn drawn(plan: &Plan, width: u32, height: u32) -> Drawing {
    #[cfg(test)]
    DRAWN.set(DRAWN.get() + 1);
    let mut boxes = Boxes::default();
    let field = Area {
        x: 0.0,
        y: 0.0,
        w: f64::from(width),
        h: f64::from(height),
    };
    place_cells(&plan.cells, field, 0, plan.of_few_files, &mut boxes);

    let grids_at = |files_per_dot: u32| -> Vec<DotGrid> {
        plan.grids
            .iter()
            .zip(&boxes.grids)
            .map(|(grid, area)| {
                DotGrid::of(grid.slots.len().div_ceil(files_per_dot as usize), *area)
            })
            .collect()
    };
    let [one, more @ ..] = FILES_PER_DOT;
    let mut files_per_dot = one;
    let mut grids = grids_at(one);
    for next in more {
        if median_pitch(&grids).is_none_or(|pitch| pitch >= LEAST_MEDIAN_PITCH_PX) {
            break;
        }
        files_per_dot = next;
        grids = grids_at(next);
    }

    let mut first_dots = vec![0_u32];
    let mut positions = Vec::new();
    let mut leaves = Vec::new();
    for (grid, dots) in plan.grids.iter().zip(&grids) {
        let first_dot = first_dots.last().copied().unwrap_or_default();
        for (dot, files) in grid.slots.chunks(files_per_dot as usize).enumerate() {
            let place = if files.iter().any(Option::is_some) {
                dots.place(dot)
            } else {
                HOLE
            };
            positions.extend(place.into_iter().flat_map(u16::to_le_bytes));
        }
        let count = u32::try_from(dots.count).unwrap_or(u32::MAX);
        leaves.push(FieldLeaf {
            first_dot,
            dots: count,
            pitch: to_step(dots.pitch()),
        });
        first_dots.push(first_dot + count);
    }
    let first_dot_of = |grid: usize| first_dots.get(grid).copied().unwrap_or_default();
    let folders = boxes
        .plates
        .into_iter()
        .map(|plate| {
            let first_dot = first_dot_of(plate.grids.start);
            let files = plan
                .grids
                .get(plate.grids.clone())
                .unwrap_or_default()
                .iter()
                .map(super::plan::Grid::files)
                .sum::<usize>();
            FieldFolder {
                path: plate.path,
                name: plate.name,
                kind: plate.kind,
                level: plate.level,
                x: to_step(plate.area.x),
                y: to_step(plate.area.y),
                w: to_step(plate.area.w),
                h: to_step(plate.area.h),
                files: u32::try_from(files).unwrap_or(u32::MAX),
                first_dot,
                dots: first_dot_of(plate.grids.end) - first_dot,
            }
        })
        .collect();
    Drawing {
        files_per_dot,
        folders,
        leaves,
        positions: STANDARD.encode(positions),
    }
}

fn to_step(px: f64) -> f64 {
    (px * STEPS_PER_PX).round() / STEPS_PER_PX
}

/// Places the parts of a folder `depth` folders from the top in `area`.
fn place_cells(cells: &[Cell], area: Area, depth: u8, of_few: bool, boxes: &mut Boxes) {
    let weights: Vec<usize> = cells.iter().map(|cell| cell.weight).collect();
    for (cell, area) in cells.iter().zip(squarified(&weights, area)) {
        let inset = if depth == 0 {
            ROOT_INSET_PX
        } else {
            INNER_INSET_PX
        };
        let inner = area.inset_all(inset);
        let folder_name = cell.path.rsplit('/').next().unwrap_or_default();
        let name_px = match depth {
            0 if area.h > ROOT_NAME_OVER_PX => ROOT_NAME_PX,
            1 if cell.kind == FolderKind::Folder
                && area.h > SECOND_NAME_OVER_PX
                && inner.w > width_of(folder_name) =>
            {
                SECOND_NAME_PX
            }
            _ => 0.0,
        };
        if depth < 2 {
            boxes.plates.push(Plate {
                area: inner.inset_all(-PLATE_EDGE_PX),
                name: if name_px > 0.0 {
                    folder_name.to_string()
                } else {
                    String::new()
                },
                path: cell.path.clone(),
                kind: cell.kind,
                level: depth + 1,
                grids: cell.grids.clone(),
            });
        }
        let edge = match (cell.kind, depth) {
            (FolderKind::Folder, 0) => 3.0,
            (FolderKind::Folder, _) => 1.0,
            _ => 2.0,
        };
        let content = inner.inset(edge, name_px, edge, edge);
        match &cell.inside {
            Inside::Cells(inside) => place_cells(inside, content, depth + 1, of_few, boxes),
            Inside::Grid => {
                let padding = if of_few {
                    GRID_PADDING_OF_FEW_PX
                } else {
                    GRID_PADDING_PX
                };
                boxes
                    .grids
                    .push(content.inset(padding, 0.0, padding, padding));
            }
        }
    }
}

fn width_of(name: &str) -> f64 {
    name.chars()
        .map(|letter| {
            if letter.is_ascii() {
                LETTER_PX
            } else {
                WIDE_LETTER_PX
            }
        })
        .sum::<f64>()
        + NAME_PADDING_PX
}

/// Areas in proportion to `weights`, largest first, each as near a square as a row allows.
/// O(weights).
pub(super) fn squarified(weights: &[usize], area: Area) -> Vec<Area> {
    let mut placed = Vec::with_capacity(weights.len());
    let mut free = area;
    let mut left = of_count(weights.iter().sum::<usize>());
    let mut rest = weights;
    while let Some(largest) = rest.first() {
        let stands = free.w >= free.h;
        let (long, side) = if stands {
            (free.w, free.h)
        } else {
            (free.h, free.w)
        };
        // How far from a square the worst part is when `sum` of the weight left shares one row.
        let worst = |smallest: usize, sum: f64| {
            let thick = sum / left * long;
            [*largest, smallest]
                .into_iter()
                .map(|weight| {
                    let length = of_count(weight) / sum * side;
                    (thick / length).max(length / thick)
                })
                .fold(0.0, f64::max)
        };
        let mut sum = 0.0;
        let mut count = 0;
        let mut best = f64::INFINITY;
        for weight in rest {
            let next = worst(*weight, sum + of_count(*weight));
            if next > best {
                break;
            }
            best = next;
            sum += of_count(*weight);
            count += 1;
        }
        let (row, after) = rest.split_at(count.max(1));
        let thick = sum / left * long;
        let mut offset = 0.0;
        for weight in row {
            let length = of_count(*weight) / sum * side;
            placed.push(if stands {
                Area {
                    x: free.x,
                    y: free.y + offset,
                    w: thick,
                    h: length,
                }
            } else {
                Area {
                    x: free.x + offset,
                    y: free.y,
                    w: length,
                    h: thick,
                }
            });
            offset += length;
        }
        if stands {
            free.x += thick;
            free.w -= thick;
        } else {
            free.y += thick;
            free.h -= thick;
        }
        left -= sum;
        rest = after;
    }
    placed
}

struct DotGrid {
    count: usize,
    columns: usize,
    area: Area,
    column_px: f64,
    row_px: f64,
}

impl DotGrid {
    fn of(count: usize, area: Area) -> Self {
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "rounded just before, and held to the dots just after"
        )]
        let columns = (of_count(count) * area.w / area.h).sqrt().round() as usize;
        let columns = columns.clamp(1, count.max(1));
        let rows = count.div_ceil(columns).max(1);
        Self {
            count,
            columns,
            area,
            column_px: area.w / of_count(columns),
            row_px: area.h / of_count(rows),
        }
    }

    fn pitch(&self) -> f64 {
        self.column_px.min(self.row_px)
    }

    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "rounded, and from 0 to `MAX_SIDE_PX`, whose steps 16 bits hold"
    )]
    fn place(&self, dot: usize) -> [u16; 2] {
        let center = |index: usize, px: f64| (of_count(index) + 0.5) * px;
        [
            self.area.x + center(dot % self.columns, self.column_px),
            self.area.y + center(dot / self.columns, self.row_px),
        ]
        .map(|px| (px * STEPS_PER_PX).round() as u16)
    }
}

/// The pitch half the dots are at or under; `None` without dots.
fn median_pitch(grids: &[DotGrid]) -> Option<f64> {
    let mut pitches: Vec<(f64, usize)> = grids
        .iter()
        .map(|grid| (grid.pitch(), grid.count))
        .collect();
    pitches.sort_by(|a, b| a.0.total_cmp(&b.0));
    let half = pitches.iter().map(|(_, dots)| dots).sum::<usize>() / 2;
    let mut seen = 0;
    pitches.into_iter().find_map(|(pitch, dots)| {
        seen += dots;
        (seen > half).then_some(pitch)
    })
}
