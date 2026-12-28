//! The tree against the rule in its own words, slowly, over random histories: read only as far as it
//! needs, and kept while the branches move.

use std::cell::Cell;
use std::cmp::Reverse;
use std::collections::BTreeSet;
use std::fmt::Write as _;

use super::reading::{History, Read, Tips, Walked};
use super::*;

/// The same numbers on every run.
struct Dice(u64);

impl Dice {
    fn below(&mut self, most: usize) -> usize {
        let next = self.0.wrapping_mul(6_364_136_223_846_793_005);
        self.0 = next.wrapping_add(1_442_695_040_888_963_407);
        usize::try_from(self.0 >> 33).unwrap() % most
    }
}

type Commits = BTreeSet<usize>;

/// By a commit's number its time and parents, which have lower numbers.
#[derive(Clone)]
struct Planted {
    commits: Vec<(i64, Vec<usize>)>,
    heads: Vec<(String, usize)>,
    trunk: usize,
    mine: usize,
    rows_read: Cell<usize>,
}

fn name(at: usize) -> Name {
    Name::read(&format!("{:040x}", at + 1)).unwrap()
}

fn number(name: Name) -> usize {
    usize::from_str_radix(&name.to_string(), 16).unwrap() - 1
}

impl Planted {
    fn random(dice: &mut Dice) -> Self {
        let mut planted = Self {
            commits: Vec::new(),
            heads: Vec::new(),
            trunk: 0,
            mine: 0,
            rows_read: Cell::new(0),
        };
        for _ in 0..4 + dice.below(50) {
            planted.commit(dice);
        }
        planted.trunk = planted.any(dice);
        planted.mine = planted.any(dice);
        for n in 0..=dice.below(14) {
            let at = planted.any(dice);
            planted.heads.push((format!("b{n:02}"), at));
        }
        planted
    }

    /// One of the newest, which no order of time tells apart from the others.
    fn any(&self, dice: &mut Dice) -> usize {
        self.commits.len() - 1 - dice.below(self.commits.len().min(25))
    }

    /// Never before a parent of it, though often at the same time.
    fn commit(&mut self, dice: &mut Dice) -> usize {
        let mut parents = Vec::new();
        let made = self.commits.len();
        if made > 0 && dice.below(40) > 0 {
            for _ in 0..[1, 1, 1, 2, 2, 3][dice.below(6)] {
                let parent = made - 1 - dice.below(made.min(12));
                if !parents.contains(&parent) {
                    parents.push(parent);
                }
            }
        }
        let after = parents
            .iter()
            .map(|of| self.commits[*of].0)
            .max()
            .unwrap_or(0);
        let time = after + i64::try_from(dice.below(3)).unwrap();
        self.commits.push((time, parents));
        made
    }

    fn tips(&self) -> Tips {
        Tips {
            trunk: Some(name(self.trunk)),
            mine: Some(name(self.mine)),
            heads: self
                .heads
                .iter()
                .map(|(of, at)| (of.clone(), name(*at)))
                .collect(),
            also: Vec::new(),
        }
    }

    fn row(&self, at: usize) -> String {
        let (made, parents) = &self.commits[at];
        let mut row = format!("{made} {}", name(at));
        for parent in parents {
            write!(row, " {}", name(*parent)).unwrap();
        }
        row
    }

    fn all_in(&self, tip: usize) -> Commits {
        let mut all = Commits::new();
        let mut open = vec![tip];
        while let Some(at) = open.pop() {
            if all.insert(at) {
                open.extend(&self.commits[at].1);
            }
        }
        all
    }

    fn is_merge(&self, at: usize) -> bool {
        self.commits[at].1.len() > 1
    }

    /// The first-parent path from `tip` down to what `known` holds.
    fn path(&self, tip: usize, known: &Commits) -> Vec<usize> {
        let path = std::iter::successors(Some(tip), |at| self.commits[*at].1.first().copied());
        path.take_while(|at| !known.contains(at)).collect()
    }

    /// How many commits that are no merge `at` brought to its line; `None` for no merge.
    fn brought(&self, at: usize, known: &Commits) -> Option<u64> {
        let (first, others) = self.commits[at].1.split_first()?;
        let line = &self.all_in(*first) | known;
        let all: Commits = others.iter().flat_map(|of| self.all_in(*of)).collect();
        let new = all
            .difference(&line)
            .filter(|of| !self.is_merge(**of))
            .count();
        (!others.is_empty()).then_some(new as u64)
    }

    fn rows(&self, tip: usize, known: &Commits) -> Vec<(usize, Option<u64>)> {
        let rows = self.path(tip, known).into_iter();
        let rows = rows.map(|at| (at, self.brought(at, known)));
        rows.filter(|(_, brought)| *brought != Some(0)).collect()
    }

    /// Names, the line and commit it hangs on, the commit it shows and its rows.
    fn slow_twigs(&self) -> Vec<Told> {
        let trunk = self.all_in(self.trunk);
        let known = &trunk | &self.all_in(self.mine);
        let trunk_path = self.path(self.trunk, &Commits::new());
        let mine: Vec<usize> = self
            .rows(self.mine, &trunk)
            .iter()
            .map(|(at, _)| *at)
            .collect();
        // In the order of how much each holds that none before it does, until none holds any more.
        let mut taken = known.clone();
        let mut twigs = Vec::new();
        loop {
            let left = |head: &&(String, usize)| (&self.all_in(head.1) - &taken).len();
            let next = self
                .heads
                .iter()
                .max_by_key(|head| (left(head), Reverse(head.0.clone())));
            let Some((_, tip)) = next.filter(|head| left(head) > 0) else {
                break;
            };
            let all = self.all_in(*tip);
            taken = &taken | &all;
            let held = |rows: &[usize]| rows.iter().find(|at| all.contains(at)).copied();
            let on = match (held(&mine), held(&trunk_path)) {
                (Some(at), _) => format!("mine {at}"),
                (None, Some(at)) => format!("trunk {at}"),
                (None, None) => "nothing".to_string(),
            };
            let rows = self.rows(*tip, &known);
            let mut path = self.path(*tip, &known).into_iter();
            let made_on_it = path.find(|at| !self.is_merge(*at));
            let shows = made_on_it
                .or_else(|| rows.first().map(|row| row.0))
                .unwrap_or(*tip);
            let names = self.heads.iter().filter(|(_, at)| at == tip);
            let mut names: Vec<String> = names.map(|(name, _)| name.clone()).collect();
            names.sort();
            twigs.push((names, on, shows, rows));
        }
        twigs.sort();
        twigs
    }

    /// Everything the tree says, checked against the slow rule.
    fn check(&self, read: &mut Read, about: &str) {
        let tree = read.tree();
        let graph = &read.graph;
        let at = |at: At| number(graph.name(at).unwrap());
        let rows = |rows: &[Row]| {
            rows.iter()
                .map(|row| (at(row.at), row.brought))
                .collect::<Vec<_>>()
        };
        let trunk = self.all_in(self.trunk);
        let on = |place: &Place| match place.on {
            On::Mine(row) => format!("mine {}", at(row)),
            On::Trunk(row) => format!("trunk {}", at(row)),
            On::Nothing => "nothing".to_string(),
            On::Unknown => "unknown".to_string(),
        };
        let mut told: Vec<Told> = Vec::new();
        for place in &tree.places {
            let twigs: Vec<&Twig> = place.twigs.iter().chain(&place.folded).collect();
            told.extend(twigs.iter().map(|twig| {
                (
                    twig.names.clone(),
                    on(place),
                    at(twig.shows),
                    rows(&twig.own.rows),
                )
            }));
            let time = |twig: &&Twig| self.commits[at(twig.shows)].0;
            assert!(
                twigs.is_sorted_by_key(|twig| (Reverse(time(twig)), &twig.names)),
                "{about}"
            );
            assert!(place.twigs.len() <= MOST_AT_ONE_PLACE, "{about}");
            assert!(place.folded.is_empty() || place.twigs.len() == MOST_AT_ONE_PLACE - 1);
        }
        told.sort();
        assert_eq!(told, self.slow_twigs(), "{about}");

        let mine = self.rows(self.mine, &trunk);
        assert_eq!(rows(&tree.mine.rows), mine, "{about}");
        let owns = |own: &Own, tip: usize, known: &Commits| {
            let all = (&self.all_in(tip) - known).len() as u64;
            assert_eq!(own.commits, all, "{about}");
            let below: u64 = own.rows.iter().map(|row| row.commits).sum();
            assert_eq!(below, if own.rows.is_empty() { 0 } else { all }, "{about}");
        };
        owns(&tree.mine, self.mine, &trunk);
        let known = &trunk | &self.all_in(self.mine);
        for twig in tree
            .places
            .iter()
            .flat_map(|it| it.twigs.iter().chain(&it.folded))
        {
            owns(&twig.own, at(twig.tip), &known);
        }
        let has_twigs = |row: &Row| tree.places.iter().any(|place| place.on == On::Mine(row.at));
        let lowest = tree
            .mine
            .rows
            .iter()
            .rposition(has_twigs)
            .map_or(0, |at| at + 1);
        let shown = if lowest > 8 { 8 } else { lowest.max(5) };
        assert_eq!(tree.shown, shown.min(mine.len()), "{about}");

        let path = self.path(self.trunk, &Commits::new());
        let all_mine = self.all_in(self.mine);
        let meets = if trunk.contains(&self.mine) {
            path.iter()
                .rfind(|at| self.all_in(**at).contains(&self.mine))
        } else {
            path.iter().find(|at| all_mine.contains(at))
        };
        assert_eq!(tree.meets.map(at), meets.copied(), "{about}");
        let first = path
            .iter()
            .take(TRUNK_ROWS)
            .map(|at| (*at, self.brought(*at, &Commits::new())));
        assert_eq!(rows(&tree.trunk), first.collect::<Vec<_>>(), "{about}");
        assert_eq!(tree.trunk_goes_on, path.len() > TRUNK_ROWS, "{about}");

        // No branch is lost, and none is there twice.
        let mut there: Vec<String> = told.into_iter().flat_map(|twig| twig.0).collect();
        for inside in &tree.inside {
            there.extend(inside.names.iter().cloned());
            let (tip, holder) = (at(inside.tip), at(inside.holder));
            assert!(self.all_in(holder).contains(&tip), "{about}");
            if let Some(by) = inside.by.map(at) {
                let before = self.commits[by].1[0];
                assert!(self.path(holder, &Commits::new()).contains(&by), "{about}");
                assert!(
                    self.all_in(by).contains(&tip) && !self.all_in(before).contains(&tip),
                    "{about}"
                );
            }
        }
        let apart = self
            .heads
            .iter()
            .filter(|(_, at)| *at == self.mine || *at == self.trunk);
        there.extend(apart.map(|(name, _)| name.clone()));
        there.sort_unstable();
        let mut all: Vec<String> = self.heads.iter().map(|(name, _)| name.clone()).collect();
        all.sort_unstable();
        assert_eq!(there, all, "{about}");
    }
}

type Told = (Vec<String>, String, usize, Vec<(usize, Option<u64>)>);

/// As Git walks: the newest of those it knows of comes next, of two at one time the one it met first.
impl History for &Planted {
    fn walk(&mut self, tips: &Tips, take: &mut dyn FnMut(&str) -> bool) -> Result<Walked, String> {
        let mut met: Vec<usize> = Vec::new();
        let mut open: Vec<usize> = Vec::new();
        let look_at = |at: usize, met: &mut Vec<usize>, open: &mut Vec<usize>| {
            if !met.contains(&at) {
                met.push(at);
                open.push(at);
            }
        };
        for tip in tips.all() {
            look_at(number(tip), &mut met, &mut open);
        }
        while !open.is_empty() {
            let newest = open.iter().map(|at| self.commits[*at].0).max().unwrap();
            let next = open
                .iter()
                .position(|at| self.commits[*at].0 == newest)
                .unwrap();
            let at = open.remove(next);
            self.rows_read.set(self.rows_read.get() + 1);
            if !take(&self.row(at)) {
                return Ok(Walked::Enough);
            }
            for parent in &self.commits[at].1 {
                look_at(*parent, &mut met, &mut open);
            }
        }
        Ok(Walked::Enough)
    }

    fn since(&mut self, new: &[Name], known: &[Name]) -> Result<String, String> {
        let all = |names: &[Name]| -> Commits {
            names
                .iter()
                .flat_map(|name| self.all_in(number(*name)))
                .collect()
        };
        let rows = all(new)
            .difference(&all(known))
            .map(|at| self.row(*at))
            .collect::<Vec<_>>();
        self.rows_read.set(self.rows_read.get() + rows.len());
        Ok(rows.join("\n"))
    }
}

const HISTORIES: u64 = 4_000;

#[test]
fn the_tree_is_what_the_rule_says_though_the_walk_ends_early() {
    let (mut ended_early, mut folded, mut inside, mut no_line) = (0, 0, 0, 0);
    for seed in 0..HISTORIES {
        let planted = Planted::random(&mut Dice(seed));
        let mut read = Read::whole(&mut &planted, planted.tips()).unwrap();
        planted.check(&mut read, &format!("seed {seed}"));
        let tree = read.tree();
        ended_early += usize::from(read.graph.read_down_to.is_some());
        folded += tree
            .places
            .iter()
            .map(|place| place.folded.len())
            .sum::<usize>();
        inside += tree.inside.len();
        no_line += usize::from(tree.mine.rows.is_empty());
    }
    let seen = [ended_early, folded, inside, no_line];
    assert!(
        seen.iter().all(|times| *times > 50),
        "too few of a kind: {seen:?}"
    );
}

#[test]
fn a_tree_that_was_kept_says_the_same_after_every_move_of_a_branch() {
    let (mut kept, mut again) = (0, 0);
    for seed in 0..HISTORIES / 16 {
        let mut dice = Dice(seed);
        let mut planted = Planted::random(&mut dice);
        let mut read = Read::whole(&mut &planted, planted.tips()).unwrap();
        for step in 0..12 {
            for _ in 0..dice.below(3) {
                planted.commit(&mut dice);
            }
            let to = planted.any(&mut dice);
            let which = dice.below(planted.heads.len());
            match dice.below(6) {
                0 => planted.trunk = to,
                1 => planted.mine = to,
                2 => planted.heads.push((format!("n{seed}-{step}"), to)),
                3 if planted.heads.len() > 1 => drop(planted.heads.remove(which)),
                _ => planted.heads[which].1 = to,
            }
            planted.rows_read.set(0);
            read = read.moved_to(&mut &planted, planted.tips()).unwrap();
            let went_on = planted.rows_read.replace(0);
            Read::whole(&mut &planted, planted.tips()).unwrap();
            planted.check(&mut read, &format!("seed {seed}, step {step}"));
            if went_on < planted.rows_read.get() {
                kept += 1;
            } else {
                again += 1;
            }
        }
    }
    assert!(
        kept > 1_000 && again > 5,
        "{kept} went on, {again} began again"
    );
}

/// Each twig but `without`, where it hangs, what it shows, and the order at one place.
fn standing(planted: &Planted, without: &str) -> Vec<(String, Vec<Told>)> {
    let mut read = Read::whole(&mut &*planted, planted.tips()).unwrap();
    let tree = read.tree();
    let at = |at: At| number(read.graph.name(at).unwrap());
    let places = tree.places.iter().map(|place| {
        let on = match place.on {
            On::Mine(row) => format!("mine {}", at(row)),
            On::Trunk(row) => format!("trunk {}", at(row)),
            other => format!("{other:?}"),
        };
        let twigs = place.twigs.iter().chain(&place.folded);
        let twigs = twigs.filter(|twig| !twig.names.iter().any(|name| name == without));
        let rows = |twig: &Twig| {
            twig.own
                .rows
                .iter()
                .map(|row| (at(row.at), row.brought))
                .collect()
        };
        let twigs = twigs.map(|twig| (twig.names.clone(), on.clone(), at(twig.shows), rows(twig)));
        (on.clone(), twigs.collect())
    });
    let mut places: Vec<_> = places
        .filter(|(_, twigs): &(_, Vec<_>)| !twigs.is_empty())
        .collect();
    places.sort();
    places
}

#[test]
fn a_commit_on_one_branch_moves_no_other() {
    let (mut on_twig, mut on_my_line, mut on_trunk) = (0, 0, 0);
    for seed in 0..HISTORIES {
        let mut dice = Dice(seed);
        let before = Planted::random(&mut dice);
        let branch = dice.below(before.heads.len());
        let (name, tip) = before.heads[branch].clone();
        // The branch stands on its commit alone, so that a commit there moves it alone.
        if before.heads.iter().filter(|(_, at)| *at == tip).count() > 1 {
            continue;
        }
        let mut after = before.clone();
        after.commits.push((1_000, vec![tip]));
        let new = after.commits.len() - 1;
        after.heads[branch].1 = new;
        match (tip == before.mine, tip == before.trunk) {
            (true, true) => continue,
            (true, false) => (after.mine, on_my_line) = (new, on_my_line + 1),
            (false, true) => (after.trunk, on_trunk) = (new, on_trunk + 1),
            (false, false) => on_twig += 1,
        }
        let (was, is) = (standing(&before, &name), standing(&after, &name));
        assert_eq!(is, was, "seed {seed}, a commit on {name}");
    }
    let seen = [on_twig, on_my_line, on_trunk];
    assert!(
        seen.iter().all(|times| *times > 50),
        "too few of a kind: {seen:?}"
    );
}
