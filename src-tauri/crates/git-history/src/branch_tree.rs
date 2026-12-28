//! The branches as twigs beside two lines: the trunk, which is the default branch's, and the checked-out
//! branch's. Which branches have a twig, where each hangs, and which lie inside another.

use std::collections::BTreeMap;

use graph::{At, Graph, Marks, Name};
use line::Lines;
use trunk::Trunk;

mod graph;
mod line;
mod reading;
mod repository;
pub(crate) mod shown;
#[cfg(test)]
mod tests;
mod trunk;

/// More twigs than this at one place: the newest of them, one fewer than this, stay, and the rest fold.
const MOST_AT_ONE_PLACE: usize = 4;
/// Of the checked-out branch, and where a twig hangs lower.
const MY_ROWS: usize = 5;
const MY_ROWS_WITH_TWIGS: usize = 8;
/// Of the trunk, with the first answer. A page of the history gives the ones below.
/// Few in a test, whose histories are short: the walk has to end before the last of them there too.
#[cfg(not(test))]
const TRUNK_ROWS: usize = 30;
#[cfg(test)]
const TRUNK_ROWS: usize = 3;

/// Where the repository stands, by places in a graph.
struct Stand {
    /// The default branch's newest commit; without a default branch the checked-out one.
    trunk: Option<At>,
    mine: Option<At>,
    /// Each local branch by its name.
    heads: Vec<(String, At)>,
    /// Commits the tree does not show whose place in the history is asked for.
    also: Vec<At>,
}

impl Stand {
    fn starts(&self) -> impl Iterator<Item = At> + '_ {
        let heads = self.heads.iter().map(|(_, at)| *at);
        self.trunk.into_iter().chain(self.mine).chain(heads)
    }
}

/// A row of a line, by its commit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Row {
    at: At,
    /// Of a merge, how many commits that are no merge it brought.
    brought: Option<u64>,
    /// Itself and all it brought, merges too, with the merges beside it that have no row.
    commits: u64,
}

/// A branch's own commits.
#[derive(Debug, Clone, Default)]
struct Own {
    rows: Vec<Row>,
    /// All it holds that the lines before it do not, as `git rev-list --count` tells it.
    commits: u64,
    /// One of them was not read.
    is_cut: bool,
    /// One of them has no parent, or none that a shallow clone has.
    reaches_a_first_commit: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum On {
    /// The newest row of the checked-out branch's line that the twig holds.
    Mine(At),
    /// The newest commit of the trunk's line that it holds.
    Trunk(At),
    /// It shares no commit with either.
    Nothing,
    /// The history was read to its limit and ended before.
    Unknown,
}

#[derive(Debug)]
struct Twig {
    /// Every branch at its newest commit.
    names: Vec<String>,
    tip: At,
    /// The newest commit made on it that is no merge, else its newest row, else its newest commit.
    shows: At,
    own: Own,
}

#[derive(Debug)]
struct Place {
    on: On,
    twigs: Vec<Twig>,
    folded: Vec<Twig>,
}

/// Where a twig hangs, by the place of a row in its line; in the order the places come.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Spot {
    Mine(usize),
    Trunk(usize),
    Nothing,
    Unknown,
}

impl Spot {
    fn on(self, mine: &Own, trunk: &Trunk) -> On {
        let on = match self {
            Self::Mine(row) => mine.rows.get(row).map(|row| On::Mine(row.at)),
            Self::Trunk(row) => trunk.line.get(row).map(|at| On::Trunk(*at)),
            Self::Nothing => Some(On::Nothing),
            Self::Unknown => None,
        };
        on.unwrap_or(On::Unknown)
    }
}

impl Place {
    /// `twigs` with the time of the commit each shows.
    fn of(on: On, mut twigs: Vec<(i64, Twig)>) -> Self {
        twigs.sort_by(|(made, twig), (other_made, other)| {
            let newest_first = other_made.cmp(made);
            newest_first.then_with(|| twig.names.cmp(&other.names))
        });
        let mut twigs: Vec<Twig> = twigs.into_iter().map(|(_, twig)| twig).collect();
        let folded = if twigs.len() > MOST_AT_ONE_PLACE {
            twigs.split_off(MOST_AT_ONE_PLACE - 1)
        } else {
            Vec::new()
        };
        Self { on, twigs, folded }
    }
}

#[derive(Debug)]
struct Inside {
    names: Vec<String>,
    tip: At,
    /// The newest commit of the line that holds it: the trunk's, mine or a twig's.
    holder: At,
    /// The merge that brought it; `None` where the holder's own line goes through it.
    by: Option<At>,
}

#[derive(Debug, Default)]
struct Tree {
    /// The trunk's first commits, whichever they are.
    trunk: Vec<Row>,
    trunk_goes_on: bool,
    /// Rows of the checked-out branch's line that the trunk does not hold, and how many stand without a
    /// press.
    mine: Own,
    shown: usize,
    /// The newest commit of the trunk's line that mine holds; where the trunk holds all of mine, the one
    /// that brought it.
    meets: Option<At>,
    places: Vec<Place>,
    inside: Vec<Inside>,
    /// It was read down to a commit without a parent, which in a shallow clone may have one.
    reaches_a_first_commit: bool,
}

fn names_by_tip(stand: &Stand) -> BTreeMap<At, Vec<String>> {
    let mut names: BTreeMap<At, Vec<String>> = BTreeMap::new();
    for (name, tip) in &stand.heads {
        names.entry(*tip).or_default().push(name.clone());
    }
    for names in names.values_mut() {
        names.sort_unstable();
    }
    names
}

/// Linear in the commits read, but for a walk of its own that each twig takes over what it holds.
fn lay_out(graph: &Graph, stand: &Stand) -> Tree {
    let trunk = Trunk::of(graph, stand);
    let names = names_by_tip(stand);

    let mut my_lines = Lines::new(graph);
    let own = stand.mine.filter(|tip| !trunk.holds(*tip));
    let mine = own.map_or_else(Own::default, |tip| {
        my_lines.draw(tip, |at| trunk.holds(at)).1
    });
    let is_mine = |at: At| own.is_some() && my_lines.by(at).is_some();
    let mut my_places = Marks::of(graph, None);
    for (place, row) in mine.rows.iter().enumerate() {
        my_places.set(row.at, Some(place));
    }
    let on_mine = least(graph, &trunk.order, &my_places);
    let on_trunk = least(graph, &trunk.order, &trunk.places);

    // A branch that another one holds comes with that one, so what is left are those that none holds.
    let mut is_held = Marks::of(graph, false);
    for of in trunk.order.iter().flat_map(|at| graph.parents(*at)) {
        is_held.set(*of, true);
    }
    let stands_apart = |at: At| Some(at) == stand.mine || Some(at) == stand.trunk;
    // By the time a line took one in: the first to take it holds it, so that a later one changes nothing.
    let mut holders: BTreeMap<At, (i64, Name, At, At)> = BTreeMap::new();
    let within: Vec<At> = names.keys().copied().collect();
    let within = within
        .into_iter()
        .filter(|at| is_held.get(*at) && !trunk.holds(*at));
    let within: Vec<At> = within.filter(|at| !is_mine(*at)).collect();

    let mut lines = Lines::new(graph);
    let mut hanging: BTreeMap<Spot, Vec<(i64, Twig)>> = BTreeMap::new();
    for (tip, names) in &names {
        if is_held.get(*tip) || trunk.holds(*tip) || stands_apart(*tip) {
            continue;
        }
        let (line, its_own) = lines.draw(*tip, |at| trunk.holds(at) || is_mine(at));
        for at in &within {
            if let Some((by, name)) = lines.by(*at).zip(graph.name(*tip)) {
                let took = (graph.made(by), name, *tip, by);
                let first = holders.entry(*at).or_insert(took);
                *first = took.min(*first);
            }
        }
        let shows = shown_by(graph, &line, &its_own).unwrap_or(*tip);
        let spot = match (on_mine.get(*tip), on_trunk.get(*tip)) {
            (Some(row), _) => Spot::Mine(row),
            (None, Some(row)) => Spot::Trunk(row),
            (None, None) if its_own.is_cut => Spot::Unknown,
            (None, None) => Spot::Nothing,
        };
        let twig = Twig {
            names: names.clone(),
            tip: *tip,
            shows,
            own: its_own,
        };
        hanging
            .entry(spot)
            .or_default()
            .push((graph.made(shows), twig));
    }

    let lowest = hanging.keys().filter_map(|spot| match spot {
        Spot::Mine(row) => Some(row + 1),
        _ => None,
    });
    let lowest = lowest.max().unwrap_or(0);
    let places = hanging.into_iter();
    let places = places.map(|(spot, twigs)| Place::of(spot.on(&mine, &trunk), twigs));
    let places = places.collect();

    let inside = names.into_iter().filter_map(|(tip, names)| {
        let (holder, by) = if stands_apart(tip) {
            return None;
        } else if let Some(by) = trunk.taken_by(tip) {
            (stand.trunk?, by)
        } else if is_mine(tip) {
            (own?, my_lines.by(tip)?)
        } else {
            let (_, _, holder, by) = holders.get(&tip)?;
            (*holder, *by)
        };
        Some(Inside {
            names,
            tip,
            holder,
            by: (by != tip).then_some(by),
        })
    });
    let mut inside: Vec<Inside> = inside.collect();
    inside.sort_by(|a, b| a.names.cmp(&b.names));

    let is_first = |at: &At| graph.is_read(*at) && graph.parents(*at).is_empty();
    Tree {
        trunk: trunk_rows(graph, &trunk),
        trunk_goes_on: trunk.line.len() > TRUNK_ROWS,
        shown: lowest
            .clamp(MY_ROWS, MY_ROWS_WITH_TWIGS)
            .min(mine.rows.len()),
        mine,
        meets: meeting(stand, &trunk, own, &on_trunk),
        places,
        inside,
        reaches_a_first_commit: trunk.order.iter().any(is_first),
    }
}

/// The newest commit made on a line that is no merge, else its newest row.
fn shown_by(graph: &Graph, line: &[At], own: &Own) -> Option<At> {
    let made_on_it = line.iter().copied().find(|at| !graph.is_merge(*at));
    made_on_it.or_else(|| own.rows.first().map(|row| row.at))
}

/// The commit of the trunk where my line ends. `own` is that line's tip where it has rows.
fn meeting(
    stand: &Stand,
    trunk: &Trunk,
    own: Option<At>,
    on_trunk: &Marks<Option<usize>>,
) -> Option<At> {
    match own {
        Some(tip) => trunk.line.get(on_trunk.get(tip)?).copied(),
        None => trunk.taken_by(stand.mine?),
    }
}

/// For each commit the least place of one that it holds or is.
fn least(graph: &Graph, order: &[At], places: &Marks<Option<usize>>) -> Marks<Option<usize>> {
    let mut least = Marks::of(graph, None);
    for at in order.iter().rev() {
        let held = graph.parents(*at).iter().filter_map(|of| least.get(*of));
        let found = held.chain(places.get(*at)).min();
        least.set(*at, found);
    }
    least
}

fn trunk_rows(graph: &Graph, trunk: &Trunk) -> Vec<Row> {
    let listed: Vec<At> = trunk.line.iter().take(TRUNK_ROWS).copied().collect();
    let row = |at: &At| {
        let mut news = 0;
        let mut is_seen = std::collections::HashSet::new();
        let mut open: Vec<At> = graph.parents(*at).to_vec();
        while let Some(of) = open.pop() {
            if trunk.taken_by(of) == Some(*at) && is_seen.insert(of) {
                news += u64::from(!graph.is_merge(of));
                open.extend(graph.parents(of));
            }
        }
        Row {
            at: *at,
            brought: graph.is_merge(*at).then_some(news),
            commits: 1 + is_seen.len() as u64,
        }
    };
    listed.iter().map(row).collect()
}
