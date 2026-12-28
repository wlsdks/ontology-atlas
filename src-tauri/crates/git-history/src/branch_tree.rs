//! Which branches have a twig beside the checked-out branch's line and the default branch's, where each
//! hangs, and which branches lie inside another.

use std::collections::{BTreeMap, HashMap};

use graph::{At, Brought, Graph};

mod graph;
#[cfg(test)]
mod tests;

/// More twigs than this at one place: the newest of them, one fewer than this, stay, and the rest fold.
const MOST_AT_ONE_PLACE: usize = 4;
/// Of the checked-out branch, and where a twig hangs lower.
const MY_ROWS: usize = 5;
const MY_ROWS_WITH_TWIGS: usize = 8;

/// A row of one of the two lines, by its commit.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum On<'a> {
    Mine(&'a str),
    Main(&'a str),
    /// It shares no commit with either.
    Nothing,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Twig<'a> {
    /// Every branch at its newest commit.
    names: Vec<&'a str>,
    tip: &'a str,
    /// The newest commit made on it that is no merge, else its newest row, else its newest commit.
    shows: &'a str,
    rows: usize,
}

#[derive(Debug, PartialEq, Eq)]
struct Place<'a> {
    on: On<'a>,
    twigs: Vec<Twig<'a>>,
    folded: Vec<Twig<'a>>,
}

impl<'a> Place<'a> {
    /// `twigs` with the time of the commit each shows.
    fn of(on: On<'a>, mut twigs: Vec<(i64, Twig<'a>)>) -> Self {
        twigs.sort_by(|(made, twig), (other_made, other)| {
            let newest_first = other_made.cmp(made);
            newest_first.then_with(|| twig.names.cmp(&other.names))
        });
        let mut twigs: Vec<Twig<'a>> = twigs.into_iter().map(|(_, twig)| twig).collect();
        let folded = if twigs.len() > MOST_AT_ONE_PLACE {
            twigs.split_off(MOST_AT_ONE_PLACE - 1)
        } else {
            Vec::new()
        };
        Self { on, twigs, folded }
    }
}

#[derive(Debug, PartialEq, Eq)]
struct Inside<'a> {
    names: Vec<&'a str>,
    tip: &'a str,
    /// The newest commit of the line that holds it: the default branch's, mine or a twig's.
    holder: &'a str,
    /// The merge that brought it; `None` where the holder's own line goes through it.
    by: Option<&'a str>,
}

#[derive(Debug, Default, PartialEq, Eq)]
struct Tree<'a> {
    /// Rows of the checked-out branch's line, and how many stand without a press.
    mine: Vec<&'a str>,
    shown: usize,
    /// The newest commit of the default branch that mine holds.
    meets: Option<&'a str>,
    places: Vec<Place<'a>>,
    inside: Vec<Inside<'a>>,
}

/// The default branch's line in its whole history.
struct Main<'a> {
    graph: Graph<'a>,
    brought: Option<Brought>,
    rows: Vec<At>,
    /// For each commit the place in `rows` of the newest row it holds.
    newest: Vec<Option<usize>>,
}

impl<'a> Main<'a> {
    fn of(graph: Graph<'a>, tip: &str) -> Self {
        let tip = graph.find(tip);
        let brought = tip.map(|tip| graph.brought(tip, |_| false));
        let rows = tip.zip(brought.as_ref());
        let rows = rows.map_or_default(|(tip, brought)| graph.rows(tip, brought));
        let places = by_hash(&graph, &rows);
        let newest = graph.least(|hash| places.get(hash).copied());
        Self {
            graph,
            brought,
            rows,
            newest,
        }
    }

    fn newest_in(&self, hash: &str) -> Option<usize> {
        *self.newest.get(self.graph.find(hash)?)?
    }

    fn row(&self, place: usize) -> Option<&'a str> {
        Some(self.graph.hash(*self.rows.get(place)?))
    }
}

fn by_hash<'a>(graph: &Graph<'a>, rows: &[At]) -> HashMap<&'a str, usize> {
    let rows = rows.iter().enumerate();
    rows.map(|(place, at)| (graph.hash(*at), place)).collect()
}

/// `past` holds what the branches hold and the default branch does not; `heads` are the branches' names
/// and newest commits, `mine` the checked-out commit. Linear in the commits, but for a walk of its own
/// that each twig takes over what it holds.
fn tree<'a>(
    main: &Main<'a>,
    main_tip: &'a str,
    past: &Graph<'a>,
    heads: &[(&'a str, &'a str)],
    mine: Option<&'a str>,
) -> Tree<'a> {
    let mut names: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    for (name, tip) in heads {
        names.entry(tip).or_default().push(name);
    }
    for names in names.values_mut() {
        names.sort_unstable();
    }

    let my_tip = mine.and_then(|hash| past.find(hash));
    let my_brought = my_tip.map(|tip| past.brought(tip, |_| false));
    let my_rows = my_tip.zip(my_brought.as_ref());
    let my_rows = my_rows.map_or_default(|(tip, brought)| past.rows(tip, brought));
    let is_mine = |at: At| my_brought.as_ref().is_some_and(|it| it.by(at).is_some());
    let my_places = by_hash(past, &my_rows);
    let on_mine = past.least(|hash| my_places.get(hash).copied());
    let on_main = past.least(|hash| main.newest_in(hash));
    let at_of = |list: &[Option<usize>], at: At| list.get(at).copied().flatten();

    // A branch that another one holds comes with that one, so what is left are those that none holds.
    let held = past.held();
    let is_held = |at: At| held.get(at).copied().unwrap_or(false);
    let mut lines: Vec<(At, Brought)> = Vec::new();
    let mut hanging: BTreeMap<(bool, usize), Vec<(i64, Twig<'a>)>> = BTreeMap::new();
    for (tip, names) in &names {
        let Some(at) = past
            .find(tip)
            .filter(|at| !is_held(*at) && Some(*at) != my_tip)
        else {
            continue;
        };
        let brought = past.brought(at, is_mine);
        let rows = past.rows(at, &brought);
        let mut own = past.line(at).take_while(|at| !is_mine(*at));
        let shows = own.find(|at| !past.is_merge(*at));
        let shows = shows.or_else(|| rows.first().copied()).unwrap_or(at);
        let place = match (at_of(&on_mine, at), at_of(&on_main, at)) {
            (Some(row), _) => (false, row),
            (None, row) => (true, row.unwrap_or(usize::MAX)),
        };
        let twig = Twig {
            names: names.clone(),
            tip,
            shows: past.hash(shows),
            rows: rows.len(),
        };
        let twigs = hanging.entry(place).or_default();
        twigs.push((past.made(shows), twig));
        lines.push((at, brought));
    }

    let lowest = hanging.keys().filter(|(is_main, _)| !is_main);
    let lowest = lowest.map(|(_, row)| row + 1).max().unwrap_or(0);
    let places = hanging.into_iter().map(|((is_main, row), twigs)| {
        let on = if is_main {
            main.row(row).map(On::Main)
        } else {
            my_rows.get(row).map(|at| On::Mine(past.hash(*at)))
        };
        Place::of(on.unwrap_or(On::Nothing), twigs)
    });
    let places = places.collect();

    let inside = names.iter().filter_map(|(tip, names)| {
        let (holder, by) = match past.find(tip) {
            None => {
                let (at, brought) = (main.graph.find(tip)?, main.brought.as_ref()?);
                (main_tip, main.graph.hash(brought.by(at)?))
            }
            Some(at) if Some(at) == my_tip || !is_held(at) => return None,
            Some(at) if is_mine(at) => {
                let by = my_brought.as_ref()?.by(at)?;
                (mine?, past.hash(by))
            }
            Some(at) => {
                // The one that took it first, so that another holder later changes nothing.
                let holds = lines.iter().filter_map(|(line, brought)| {
                    let by = brought.by(at)?;
                    Some((past.made(by), past.hash(*line), past.hash(by)))
                });
                let (_, holder, by) = holds.min()?;
                (holder, by)
            }
        };
        Some(Inside {
            names: names.clone(),
            tip,
            holder,
            by: (by != *tip).then_some(by),
        })
    });
    let inside = inside.collect();

    Tree {
        shown: lowest.clamp(MY_ROWS, MY_ROWS_WITH_TWIGS).min(my_rows.len()),
        mine: my_rows.iter().map(|at| past.hash(*at)).collect(),
        meets: my_tip.and_then(|at| main.row(at_of(&on_main, at)?)),
        places,
        inside,
    }
}
