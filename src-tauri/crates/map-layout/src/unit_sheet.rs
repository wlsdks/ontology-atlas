//! An organization too large for its names to stand clear on the map, as one sheet: every division
//! a block of columns, every department a column under it, every team a line. What is laid out here
//! is counted in columns and lines, once for each number of columns the sheet may have; the page
//! picks the number, the type and the line height its window holds.
#![expect(
    clippy::indexing_slicing,
    reason = "every index is a place in the units, divisions or sets this module counted itself; a stack always holds a division"
)]

use std::collections::HashSet;

use serde::Serialize;

/// A department with more teams than this takes another column.
const LINES_IN_A_COLUMN: usize = 10;
/// The most columns a sheet is laid out for: more than a window of 2400 px holds at the least type.
const COLUMNS_MAX: usize = 24;
/// A division's title, its foot and the gap under it, in lines.
const TITLE_LINES: f64 = 2.0;
/// What divides two lines of departments of one division, in lines.
const BREAK_LINES: f64 = 0.5;
/// What a division standing under another costs, and a column left empty at the end of a row of
/// divisions, squared, in lines.
const STACKED_COST: f64 = 0.1;
const EMPTY_COLUMN_COST: f64 = 0.6;
/// What a row costs for each division between two of its own, in lines: of rows as good, the ones
/// that keep the divisions' order, so a department more moves few divisions.
const APART_COST: f64 = 0.01;
/// Every way to share this many divisions out over rows is tried: 116,000 ways at nine. Above it
/// the rows are cut from the divisions in order of height.
const EVERY_WAY_UP_TO: usize = 9;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SheetUnit {
    pub id: String,
    pub parent: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetTeam {
    pub id: String,
    /// How many units stand between it and its department.
    pub depth: usize,
}

/// `id` is `None` for the units of a division that have no units of their own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetDepartment {
    pub id: Option<String>,
    pub span: usize,
    pub teams: Vec<SheetTeam>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetDivision {
    pub id: String,
    pub departments: Vec<SheetDepartment>,
}

/// How many of the division's departments stand beside each other, and how many lines they take.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SheetLine {
    pub departments: usize,
    pub lines: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetPacking {
    pub columns: usize,
    /// For each division, by its place in `UnitSheet::divisions`.
    pub division_lines: Vec<Vec<SheetLine>>,
    /// Rows of divisions, each of stacks, each of divisions of one width.
    pub rows: Vec<Vec<Vec<usize>>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitSheet {
    /// The units over every division, the top one first.
    pub above: Vec<String>,
    pub divisions: Vec<SheetDivision>,
    /// The units that are part of none and hold none: not placed in the organization yet.
    pub loose: Vec<String>,
    pub packings: Vec<SheetPacking>,
}

/// The units as a tree, by their places in the input.
struct Tree {
    tops: Vec<usize>,
    children: Vec<Vec<usize>>,
}

/// Units whose parents loop hang from the first of them. O(U).
fn tree(units: &[SheetUnit]) -> Tree {
    let place: std::collections::HashMap<&str, usize> = units
        .iter()
        .enumerate()
        .map(|(at, unit)| (unit.id.as_str(), at))
        .collect();
    let mut below = vec![Vec::new(); units.len()];
    let mut tops = Vec::new();
    for (at, unit) in units.iter().enumerate() {
        match unit.parent.as_deref().and_then(|parent| place.get(parent)) {
            Some(&parent) if parent != at => below[parent].push(at),
            _ => tops.push(at),
        }
    }
    let mut children = vec![Vec::new(); units.len()];
    let mut reached = vec![false; units.len()];
    let mut waiting = Vec::new();
    let roots = tops.len();
    for start in tops.clone().into_iter().chain(0..units.len()) {
        if reached[start] {
            continue;
        }
        reached[start] = true;
        if !tops[..roots].contains(&start) {
            tops.push(start);
        }
        waiting.push(start);
        while let Some(unit) = waiting.pop() {
            for &child in &below[unit] {
                if !reached[child] {
                    reached[child] = true;
                    children[unit].push(child);
                    waiting.push(child);
                }
            }
        }
    }
    Tree { tops, children }
}

/// Everything under `unit`, each unit after the one it is part of. O(units under it).
fn teams_under(unit: usize, units: &[SheetUnit], tree: &Tree) -> Vec<SheetTeam> {
    let mut teams = Vec::new();
    let mut waiting: Vec<(usize, usize)> = tree.children[unit]
        .iter()
        .rev()
        .map(|&child| (child, 0))
        .collect();
    while let Some((at, depth)) = waiting.pop() {
        teams.push(SheetTeam {
            id: units[at].id.clone(),
            depth,
        });
        waiting.extend(
            tree.children[at]
                .iter()
                .rev()
                .map(|&child| (child, depth + 1)),
        );
    }
    teams
}

fn department(id: Option<String>, teams: Vec<SheetTeam>) -> SheetDepartment {
    SheetDepartment {
        id,
        span: teams.len().div_ceil(LINES_IN_A_COLUMN).max(1),
        teams,
    }
}

/// The fullest department first; the units with none of their own last: a few in a line of their own
/// under the departments, so they make no column more, and otherwise together in columns.
fn division(at: usize, units: &[SheetUnit], tree: &Tree) -> SheetDivision {
    let (whole, alone): (Vec<usize>, Vec<usize>) = tree.children[at]
        .iter()
        .partition(|&&child| !tree.children[child].is_empty());
    let mut departments: Vec<SheetDepartment> = whole
        .into_iter()
        .map(|child| {
            department(
                Some(units[child].id.clone()),
                teams_under(child, units, tree),
            )
        })
        .collect();
    departments.sort_by_key(|department| std::cmp::Reverse(department.teams.len()));
    let beside: usize = departments.iter().map(|each| each.span).sum();
    if alone.len() <= beside {
        departments.extend(
            alone
                .into_iter()
                .map(|child| department(Some(units[child].id.clone()), Vec::new())),
        );
    } else {
        let teams = alone
            .into_iter()
            .map(|child| SheetTeam {
                id: units[child].id.clone(),
                depth: 0,
            })
            .collect();
        departments.push(department(None, teams));
    }
    SheetDivision {
        id: units[at].id.clone(),
        departments,
    }
}

/// A division in a sheet of some number of columns.
struct Shape {
    lines: Vec<SheetLine>,
    columns: usize,
    /// Of its departments alone: the units in a line under them leave every division where it stands.
    height: f64,
}

/// The division's departments in as few lines as `columns` allow, the lines alike in width.
/// O(departments).
fn shape(division: &SheetDivision, columns: usize) -> Shape {
    let stands_under =
        |department: &SheetDepartment| department.id.is_some() && department.teams.is_empty();
    let all: usize = division
        .departments
        .iter()
        .filter(|each| !stands_under(each))
        .map(|each| each.span)
        .sum();
    let widest = all.div_ceil(all.div_ceil(columns).max(1));
    let mut lines: Vec<(SheetLine, usize)> = Vec::new();
    let mut is_under = false;
    for department in &division.departments {
        let starts_under = stands_under(department) && !is_under;
        is_under = stands_under(department);
        let tall =
            department.teams.len().div_ceil(department.span) + usize::from(department.id.is_some());
        match lines.last_mut() {
            Some((line, wide)) if !starts_under && *wide + department.span <= widest => {
                line.departments += 1;
                line.lines = line.lines.max(tall);
                *wide += department.span;
            }
            _ => lines.push((
                SheetLine {
                    departments: 1,
                    lines: tall,
                },
                department.span,
            )),
        }
    }
    let mut height = 0.0;
    for (at, (line, _)) in lines.iter().enumerate() {
        let first: usize = lines[..at].iter().map(|(line, _)| line.departments).sum();
        if at == 0 || !stands_under(&division.departments[first]) {
            height += line.lines as f64 + if at == 0 { 0.0 } else { BREAK_LINES };
        }
    }
    Shape {
        columns: lines.iter().map(|(_, wide)| *wide).max().unwrap_or(1),
        height,
        lines: lines.into_iter().map(|(line, _)| line).collect(),
    }
}

#[derive(Clone)]
struct Row {
    stacks: Vec<Vec<usize>>,
    height: f64,
    columns: usize,
    /// Lines left empty under its stacks, over every column.
    blank: f64,
}

impl Row {
    fn of(stacks: Vec<Vec<usize>>, shapes: &[Shape]) -> Self {
        let tall = |stack: &[usize]| {
            stack
                .iter()
                .map(|&at| shapes[at].height + TITLE_LINES)
                .sum::<f64>()
        };
        let height = stacks.iter().map(|stack| tall(stack)).fold(0.0, f64::max);
        Self {
            columns: stacks.iter().map(|stack| shapes[stack[0]].columns).sum(),
            blank: stacks
                .iter()
                .map(|stack| (height - tall(stack)) * shapes[stack[0]].columns as f64)
                .sum(),
            height,
            stacks,
        }
    }

    fn cost(&self, columns: usize) -> f64 {
        let under: usize = self.stacks.iter().map(|stack| stack.len() - 1).sum();
        let empty = (columns - self.columns) as f64;
        let places = || self.stacks.iter().flatten().copied();
        let spread = places().max().unwrap_or(0) - places().min().unwrap_or(0);
        self.height
            + STACKED_COST * under as f64
            + EMPTY_COLUMN_COST * empty * empty
            + APART_COST * spread as f64
    }
}

/// The lowest row that holds `divisions`, of every way to stand them on each other.
fn lowest_row(divisions: &[usize], shapes: &[Shape], columns: usize) -> Option<Row> {
    fn stand(
        rest: &[usize],
        stacks: &mut Vec<Vec<usize>>,
        shapes: &[Shape],
        columns: usize,
        best: &mut Option<Row>,
    ) {
        let Some((&next, rest)) = rest.split_first() else {
            let row = Row::of(stacks.clone(), shapes);
            let is_better = best
                .as_ref()
                .is_none_or(|best| (row.height, row.blank) < (best.height, best.blank));
            if is_better {
                *best = Some(row);
            }
            return;
        };
        for at in 0..stacks.len() {
            if shapes[stacks[at][0]].columns == shapes[next].columns {
                stacks[at].push(next);
                stand(rest, stacks, shapes, columns, best);
                stacks[at].pop();
            }
        }
        let used: usize = stacks.iter().map(|stack| shapes[stack[0]].columns).sum();
        if used + shapes[next].columns <= columns {
            stacks.push(vec![next]);
            stand(rest, stacks, shapes, columns, best);
            stacks.pop();
        }
    }
    let mut best = None;
    stand(divisions, &mut Vec::new(), shapes, columns, &mut best);
    best
}

/// The rows of least cost over every way to share the divisions out, at most `EVERY_WAY_UP_TO`.
/// O(3^D) sets, each row once.
fn rows_of_every_way(shapes: &[Shape], columns: usize) -> Option<Vec<Row>> {
    let sets = 1_usize << shapes.len();
    let members =
        |set: usize| -> Vec<usize> { (0..shapes.len()).filter(|at| set >> at & 1 == 1).collect() };
    let row_of: Vec<Option<Row>> = (0..sets)
        .map(|set| (set != 0).then(|| lowest_row(&members(set), shapes, columns))?)
        .collect();
    // For each set of divisions, its least cost and the last row taken from it.
    let mut least: Vec<Option<(f64, usize)>> = vec![None; sets];
    least[0] = Some((0.0, 0));
    for set in 1..sets {
        let first = set.isolate_lowest_one();
        let mut taken = set;
        while taken != 0 {
            if taken & first != 0
                && let (Some(row), Some((rest, _))) = (&row_of[taken], least[set ^ taken])
            {
                let cost = row.cost(columns) + rest;
                if least[set].is_none_or(|(best, _)| cost < best - 1e-9) {
                    least[set] = Some((cost, taken));
                }
            }
            taken = (taken - 1) & set;
        }
    }
    let mut rows = Vec::new();
    let mut set = sets - 1;
    while set != 0 {
        let (_, taken) = least[set]?;
        rows.push(row_of[taken].clone()?);
        set ^= taken;
    }
    Some(rows)
}

/// The tallest of `divisions` sets the height; each after it stands under one of its width where
/// that stays within, else beside. `None` where the row has no room. O(divisions · stacks).
fn row_as_tall_as_the_first(divisions: &[usize], shapes: &[Shape], columns: usize) -> Option<Row> {
    let most = shapes[*divisions.first()?].height + TITLE_LINES;
    let mut stacks: Vec<(Vec<usize>, f64)> = Vec::new();
    let mut used = 0;
    for &at in divisions {
        let Shape {
            columns: wide,
            height,
            ..
        } = &shapes[at];
        let tall = height + TITLE_LINES;
        let under = stacks
            .iter_mut()
            .find(|(stack, stands)| shapes[stack[0]].columns == *wide && stands + tall <= most);
        if let Some((stack, stands)) = under {
            stack.push(at);
            *stands += tall;
        } else if used + wide <= columns {
            stacks.push((vec![at], tall));
            used += wide;
        } else {
            return None;
        }
    }
    Some(Row::of(
        stacks.into_iter().map(|(stack, _)| stack).collect(),
        shapes,
    ))
}

/// The rows of least cost among those cut from the divisions in order of height. O(D³).
fn rows_by_height(shapes: &[Shape], columns: usize) -> Option<Vec<Row>> {
    let mut order: Vec<usize> = (0..shapes.len()).collect();
    order.sort_by(|&a, &b| shapes[b].height.total_cmp(&shapes[a].height));
    let mut least: Vec<Option<(f64, usize, Option<Row>)>> = vec![None; order.len() + 1];
    least[0] = Some((0.0, 0, None));
    for end in 1..=order.len() {
        for start in (0..end).rev() {
            let Some(row) = row_as_tall_as_the_first(&order[start..end], shapes, columns) else {
                continue;
            };
            let Some(before) = least[start].as_ref().map(|(cost, ..)| *cost) else {
                continue;
            };
            let cost = before + row.cost(columns);
            if least[end]
                .as_ref()
                .is_none_or(|(best, ..)| cost < best - 1e-9)
            {
                least[end] = Some((cost, start, Some(row)));
            }
        }
    }
    let mut rows = Vec::new();
    let mut end = order.len();
    while end > 0 {
        let (_, start, row) = least[end].take()?;
        rows.extend(row);
        end = start;
    }
    Some(rows)
}

/// The sheet of `columns`, or `None` where one department alone is wider.
fn packing(divisions: &[SheetDivision], columns: usize) -> Option<SheetPacking> {
    let shapes: Vec<Shape> = divisions
        .iter()
        .map(|division| shape(division, columns))
        .collect();
    if shapes.iter().any(|shape| shape.columns > columns) {
        return None;
    }
    let mut rows = if shapes.len() <= EVERY_WAY_UP_TO {
        rows_of_every_way(&shapes, columns)
    } else {
        rows_by_height(&shapes, columns)
    }?;
    for row in &mut rows {
        row.stacks.sort_by(|a, b| {
            let (first_a, first_b) = (a.iter().min(), b.iter().min());
            let (a, b) = (&shapes[a[0]], &shapes[b[0]]);
            b.columns.cmp(&a.columns).then(first_a.cmp(&first_b))
        });
    }
    rows.sort_by(|a, b| {
        let widest = |row: &Row| shapes[row.stacks[0][0]].columns;
        let first = |row: &Row| row.stacks.iter().flatten().copied().min();
        widest(b).cmp(&widest(a)).then(first(a).cmp(&first(b)))
    });
    Some(SheetPacking {
        columns,
        division_lines: shapes.into_iter().map(|shape| shape.lines).collect(),
        rows: rows.into_iter().map(|row| row.stacks).collect(),
    })
}

/// `units` as one sheet, in their own order among units alike in size; `None` without a unit.
/// Where one unit stands over all the others its parts are the divisions. A unit that is part of none
/// yet changes none of them: alone it is `loose`, and over a few others it is a division of its own.
pub fn lay_out_sheet(units: &[SheetUnit]) -> Option<UnitSheet> {
    let mut seen = HashSet::new();
    let units: Vec<SheetUnit> = units
        .iter()
        .filter(|unit| seen.insert(unit.id.as_str()))
        .cloned()
        .collect();
    let tree = tree(&units);
    let (mut heads, mut loose): (Vec<usize>, Vec<usize>) = tree
        .tops
        .iter()
        .partition(|&&top| !tree.children[top].is_empty());
    if heads.is_empty() {
        std::mem::swap(&mut heads, &mut loose);
    }
    let mut beside = Vec::new();
    if heads.len() > 1
        && let Some(most) = heads
            .iter()
            .position(|&head| teams_under(head, &units, &tree).len() * 2 > units.len())
    {
        let main = heads.swap_remove(most);
        beside = std::mem::replace(&mut heads, vec![main]);
        beside.sort_unstable();
    }
    let mut above = Vec::new();
    while let [only] = heads[..] {
        let under = &tree.children[only];
        if under.iter().all(|&child| tree.children[child].is_empty()) {
            break;
        }
        above.push(units[only].id.clone());
        heads.clone_from(under);
    }
    heads.extend(beside);
    if heads.is_empty() {
        return None;
    }
    let divisions: Vec<SheetDivision> = heads
        .into_iter()
        .map(|head| division(head, &units, &tree))
        .collect();
    let every_column: usize = divisions
        .iter()
        .map(|division| {
            let wide: usize = division.departments.iter().map(|each| each.span).sum();
            wide.max(1)
        })
        .sum();
    let packings = (1..=every_column.min(COLUMNS_MAX))
        .filter_map(|columns| packing(&divisions, columns))
        .collect();
    Some(UnitSheet {
        above,
        divisions,
        loose: loose.into_iter().map(|at| units[at].id.clone()).collect(),
        packings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unit(id: &str, parent: &str) -> SheetUnit {
        SheetUnit {
            id: id.to_string(),
            parent: (!parent.is_empty()).then(|| parent.to_string()),
        }
    }

    /// `sizes`: for each division, how many teams each of its departments has.
    fn company(sizes: &[&[usize]]) -> Vec<SheetUnit> {
        let mut units = vec![unit("top", "")];
        for (d, departments) in sizes.iter().enumerate() {
            units.push(unit(&format!("d{d}"), "top"));
            for (p, &teams) in departments.iter().enumerate() {
                units.push(unit(&format!("d{d}p{p}"), &format!("d{d}")));
                units.extend(
                    (0..teams).map(|t| unit(&format!("d{d}p{p}t{t}"), &format!("d{d}p{p}"))),
                );
            }
        }
        units
    }

    fn ids(sheet: &UnitSheet) -> Vec<&str> {
        let mut ids: Vec<&str> = sheet
            .above
            .iter()
            .chain(&sheet.loose)
            .map(String::as_str)
            .collect();
        for division in &sheet.divisions {
            ids.push(&division.id);
            for department in &division.departments {
                ids.extend(department.id.as_deref());
                ids.extend(department.teams.iter().map(|team| team.id.as_str()));
            }
        }
        ids.sort_unstable();
        ids
    }

    fn assert_every_packing_holds_each_division_once(sheet: &UnitSheet) {
        assert!(!sheet.packings.is_empty());
        for packing in &sheet.packings {
            let mut placed: Vec<usize> = packing.rows.iter().flatten().flatten().copied().collect();
            placed.sort_unstable();
            assert_eq!(placed, (0..sheet.divisions.len()).collect::<Vec<_>>());
            let wide = |at: usize| shape(&sheet.divisions[at], packing.columns).columns;
            for row in &packing.rows {
                assert!(row.iter().map(|stack| wide(stack[0])).sum::<usize>() <= packing.columns);
                for stack in row {
                    assert!(stack.iter().all(|&at| wide(at) == wide(stack[0])));
                }
            }
            for (division, lines) in sheet.divisions.iter().zip(&packing.division_lines) {
                assert_eq!(
                    lines.iter().map(|line| line.departments).sum::<usize>(),
                    division.departments.len()
                );
            }
        }
    }

    #[test]
    fn the_units_under_the_one_top_unit_are_the_divisions() {
        let sheet = lay_out_sheet(&company(&[&[2, 3], &[1]])).unwrap();
        assert_eq!(sheet.above, ["top"]);
        assert_eq!(sheet.divisions.len(), 2);
        // The fuller department stands first.
        assert_eq!(
            sheet.divisions[0].departments[0].id.as_deref(),
            Some("d0p1")
        );
        assert_every_packing_holds_each_division_once(&sheet);
    }

    #[test]
    fn every_unit_stands_on_the_sheet_once() {
        for sizes in [
            &[&[2_usize, 3, 4][..], &[1], &[0, 0], &[]][..],
            &[&[30, 1], &[2]],
            &[&[4; 14], &[5; 3]],
        ] {
            let units = company(sizes);
            let sheet = lay_out_sheet(&units).unwrap();
            let mut all: Vec<&str> = units.iter().map(|unit| unit.id.as_str()).collect();
            all.sort_unstable();
            assert_eq!(ids(&sheet), all);
            assert_every_packing_holds_each_division_once(&sheet);
        }
    }

    #[test]
    fn units_whose_parents_loop_stand_on_the_sheet_once() {
        let units = [
            unit("a", "b"),
            unit("b", "c"),
            unit("c", "a"),
            unit("self", "self"),
            unit("lost", "gone"),
        ];
        let sheet = lay_out_sheet(&units).unwrap();
        assert_eq!(ids(&sheet), ["a", "b", "c", "lost", "self"]);
        assert_every_packing_holds_each_division_once(&sheet);
    }

    #[test]
    fn a_unit_that_is_part_of_none_yet_moves_no_other() {
        let company = company(&[&[2, 3], &[1, 4], &[2]]);
        let before = lay_out_sheet(&company).unwrap();
        let mut units = company;
        units.push(unit("new", ""));
        let after = lay_out_sheet(&units).unwrap();
        assert_eq!(after.loose, ["new"]);
        assert_eq!(after.above, before.above);
        assert_eq!(after.divisions, before.divisions);
        assert_eq!(after.packings, before.packings);

        units.push(unit("new team", "new"));
        let held = lay_out_sheet(&units).unwrap();
        assert_eq!(held.above, before.above);
        assert_eq!(held.divisions[..3], before.divisions);
        assert_eq!(held.divisions[3].id, "new");
        assert_every_packing_holds_each_division_once(&held);
    }

    #[test]
    fn a_department_more_leaves_the_rows_of_the_other_divisions_as_they_were() {
        let rows = |departments: usize| {
            let (wide, added) = (vec![4; 5], vec![4; departments]);
            let sizes: [&[usize]; 6] = [&wide, &wide, &[4; 4], &[5; 4], &wide, &added];
            let sheet = lay_out_sheet(&company(&sizes)).unwrap();
            let packing = sheet.packings.into_iter().find(|each| each.columns == 10);
            packing.unwrap().rows
        };
        let with = |rows: &[Vec<Vec<usize>>], division: usize| {
            rows.iter()
                .position(|row| row.iter().flatten().any(|&at| at == division))
        };
        let (before, after) = (rows(4), rows(5));
        let moved = (0..5)
            .filter(|&at| with(&before, at) != with(&after, at))
            .count();
        assert!(moved <= 1, "{before:?} {after:?}");
    }

    #[test]
    fn a_new_unit_of_a_division_stands_under_its_departments_and_moves_no_other_division() {
        let mut units = company(&[&[4; 5], &[4; 4], &[4; 5], &[4; 4]]);
        let before = lay_out_sheet(&units).unwrap();
        units.push(unit("new", "d1"));
        let after = lay_out_sheet(&units).unwrap();
        for (after, before) in after.packings.iter().zip(&before.packings) {
            assert_eq!(after.rows, before.rows, "{} columns", after.columns);
        }
        let wide = after.packings.iter().find(|each| each.columns == 9);
        let lines: Vec<(usize, usize)> = wide.unwrap().division_lines[1]
            .iter()
            .map(|line| (line.departments, line.lines))
            .collect();
        assert_eq!(lines, [(4, 5), (1, 1)]);
    }

    #[test]
    fn a_unit_deeper_than_a_team_follows_the_team_it_is_part_of() {
        let units = [
            unit("top", ""),
            unit("division", "top"),
            unit("department", "division"),
            unit("first", "department"),
            unit("second", "department"),
            unit("cell", "first"),
            unit("other", "top"),
            unit("office", "other"),
        ];
        let sheet = lay_out_sheet(&units).unwrap();
        let teams: Vec<(&str, usize)> = sheet.divisions[0].departments[0]
            .teams
            .iter()
            .map(|team| (team.id.as_str(), team.depth))
            .collect();
        assert_eq!(teams, [("first", 0), ("cell", 1), ("second", 0)]);
    }

    #[test]
    fn a_company_without_departments_is_one_division() {
        let units = [
            unit("shop", ""),
            unit("sales", "shop"),
            unit("stock", "shop"),
        ];
        let sheet = lay_out_sheet(&units).unwrap();
        assert!(sheet.above.is_empty());
        assert_eq!(sheet.divisions.len(), 1);
        assert_eq!(sheet.divisions[0].departments[0].id, None);
        assert!(lay_out_sheet(&[]).is_none());
    }

    #[test]
    fn departments_over_the_columns_break_into_lines_alike_in_width() {
        let sheet = lay_out_sheet(&company(&[&[3; 14], &[3]])).unwrap();
        let of = |columns: usize| {
            sheet
                .packings
                .iter()
                .find(|packing| packing.columns == columns)
                .unwrap()
        };
        let beside = |columns: usize| -> Vec<usize> {
            of(columns).division_lines[0]
                .iter()
                .map(|line| line.departments)
                .collect()
        };
        assert_eq!(beside(9), [7, 7]);
        assert_eq!(beside(6), [5, 5, 4]);
        assert_eq!(beside(15), [14]);
    }

    #[test]
    fn many_divisions_are_cut_into_rows_without_trying_every_way() {
        let sizes: Vec<Vec<usize>> = (0..40).map(|at| vec![at % 7 + 1; at % 4 + 1]).collect();
        let sizes: Vec<&[usize]> = sizes.iter().map(Vec::as_slice).collect();
        let sheet = lay_out_sheet(&company(&sizes)).unwrap();
        assert_every_packing_holds_each_division_once(&sheet);
    }
}
