//! The tree against the rule in its own words, slowly, over random histories.

use std::cmp::Reverse;
use std::collections::BTreeSet;
use std::fmt::Write as _;

use super::*;

/// The same numbers on every run.
struct Dice(u64);

impl Dice {
    fn below(&mut self, most: usize) -> usize {
        self.0 = (self.0.wrapping_mul(6_364_136_223_846_793_005))
            .wrapping_add(1_442_695_040_888_963_407);
        usize::try_from(self.0 >> 33).unwrap() % most
    }
}

/// By a commit's number its time and parents, which have lower numbers.
#[derive(Clone)]
struct History {
    commits: Vec<(i64, Vec<usize>)>,
    /// The first is the default branch.
    heads: Vec<(String, usize)>,
    mine: usize,
}

type Commits = BTreeSet<usize>;

impl History {
    fn random(dice: &mut Dice) -> Self {
        let mut commits: Vec<(i64, Vec<usize>)> = Vec::new();
        for at in 0..4 + dice.below(50) {
            let recent = |dice: &mut Dice| at - 1 - dice.below(at.min(12));
            let mut parents = Vec::new();
            if at > 0 && dice.below(40) > 0 {
                parents.push(recent(dice));
                for _ in 0..[0, 0, 0, 1, 1, 2][dice.below(6)] {
                    let other = recent(dice);
                    if !parents.contains(&other) {
                        parents.push(other);
                    }
                }
            }
            // Some at one time, and some before their parents.
            commits.push((i64::try_from(at / 2 + dice.below(3)).unwrap(), parents));
        }
        let head = |dice: &mut Dice| commits.len() - 1 - dice.below(commits.len().min(25));
        let heads: Vec<_> = (0..=dice.below(14))
            .map(|n| (format!("b{n:02}"), head(dice)))
            .collect();
        let mine = if dice.below(4) == 0 {
            head(dice)
        } else {
            heads[dice.below(heads.len())].1
        };
        Self {
            commits,
            heads,
            mine,
        }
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

    fn printed(&self, of: &Commits) -> String {
        let mut printed = String::new();
        for at in of.iter().rev() {
            let (made, parents) = &self.commits[*at];
            write!(printed, "{made} c{at}").unwrap();
            for parent in parents {
                write!(printed, " c{parent}").unwrap();
            }
            printed.push('\n');
        }
        printed
    }

    fn is_merge(&self, at: usize) -> bool {
        self.commits[at].1.len() > 1
    }

    /// The first-parent path from `tip` down to what `known` holds.
    fn path(&self, tip: usize, known: &Commits) -> Vec<usize> {
        let path = std::iter::successors(Some(tip), |at| self.commits[*at].1.first().copied());
        path.take_while(|at| !known.contains(at)).collect()
    }

    fn rows(&self, tip: usize, known: &Commits) -> Vec<usize> {
        let mut rows = self.path(tip, known);
        rows.retain(|at| {
            let Some((first, others)) = self.commits[*at].1.split_first() else {
                return true;
            };
            let line = &self.all_in(*first) | known;
            let new = others.iter().flat_map(|of| &self.all_in(*of) - &line);
            others.is_empty() || new.into_iter().any(|of| !self.is_merge(of))
        });
        rows
    }

    /// Names, newest commit, the row it hangs on, the commit it shows and its number of rows.
    fn slow_twigs(&self) -> Vec<(Vec<String>, String, String, String, usize)> {
        let main = self.all_in(self.heads[0].1);
        let known = &main | &self.all_in(self.mine);
        let (main_rows, my_rows) = (
            self.rows(self.heads[0].1, &Commits::new()),
            self.rows(self.mine, &main),
        );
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
            let on = match (held(&my_rows), held(&main_rows)) {
                (Some(at), _) => format!("mine c{at}"),
                (None, Some(at)) => format!("main c{at}"),
                (None, None) => "nothing".to_string(),
            };
            let rows = self.rows(*tip, &known);
            let mut made = self.path(*tip, &known).into_iter();
            let shows = made
                .find(|at| !self.is_merge(*at))
                .or_else(|| rows.first().copied())
                .unwrap_or(*tip);
            let names = self
                .heads
                .iter()
                .filter(|(_, at)| at == tip)
                .map(|(name, _)| name.clone());
            twigs.push((
                names.collect(),
                format!("c{tip}"),
                on,
                format!("c{shows}"),
                rows.len(),
            ));
        }
        twigs.sort();
        twigs
    }

    fn with_tree<T>(&self, look: impl FnOnce(&Tree<'_>) -> T) -> T {
        let main = self.all_in(self.heads[0].1);
        let mut past = self.all_in(self.mine);
        for (_, tip) in &self.heads {
            past.append(&mut self.all_in(*tip));
        }
        let (printed_main, printed_past) = (self.printed(&main), self.printed(&(&past - &main)));
        let hashes: Vec<String> = (0..self.commits.len()).map(|at| format!("c{at}")).collect();
        let heads: Vec<_> = self
            .heads
            .iter()
            .map(|(name, at)| (name.as_str(), hashes[*at].as_str()))
            .collect();
        let main_tip = heads[0].1;
        let main = Main::of(Graph::read(&printed_main), main_tip);
        look(&tree(
            &main,
            main_tip,
            &Graph::read(&printed_past),
            &heads,
            Some(&hashes[self.mine]),
        ))
    }
}

fn on(place: &Place<'_>) -> String {
    match place.on {
        On::Mine(hash) => format!("mine {hash}"),
        On::Main(hash) => format!("main {hash}"),
        On::Nothing => "nothing".to_string(),
    }
}

fn twigs(tree: &Tree<'_>) -> Vec<(Vec<String>, String, String, String, usize)> {
    let mut all = Vec::new();
    for place in &tree.places {
        for twig in place.twigs.iter().chain(&place.folded) {
            let names = twig.names.iter().map(ToString::to_string).collect();
            all.push((
                names,
                twig.tip.to_string(),
                on(place),
                twig.shows.to_string(),
                twig.rows,
            ));
        }
    }
    all.sort();
    all
}

const HISTORIES: u64 = 4_000;

#[test]
fn the_tree_is_what_the_rule_says_word_by_word() {
    let (mut on_mine, mut folded, mut inside, mut no_line) = (0, 0, 0, 0);
    for seed in 0..HISTORIES {
        let history = History::random(&mut Dice(seed));
        history.with_tree(|tree| {
            assert_eq!(twigs(tree), history.slow_twigs(), "seed {seed}");
            let main = history.all_in(history.heads[0].1);
            let rows = history.rows(history.mine, &main);
            let named: Vec<String> = rows.iter().map(|at| format!("c{at}")).collect();
            assert_eq!(tree.mine, named, "seed {seed}");
            on_mine += usize::from(
                tree.places
                    .iter()
                    .any(|place| matches!(place.on, On::Mine(_))),
            );
            no_line += usize::from(tree.mine.is_empty());

            let all_mine = history.all_in(history.mine);
            let main_rows = history.rows(history.heads[0].1, &Commits::new());
            let meets = main_rows
                .iter()
                .find(|at| !main.contains(&history.mine) && all_mine.contains(at));
            assert_eq!(
                tree.meets.map(str::to_string),
                meets.map(|at| format!("c{at}"))
            );
            let has_twigs = |row: &&str| tree.places.iter().any(|place| place.on == On::Mine(row));
            let lowest = tree.mine.iter().rposition(has_twigs).map_or(0, |at| at + 1);
            let shown = if lowest > 8 { 8 } else { lowest.max(5) };
            assert_eq!(tree.shown, shown.min(rows.len()), "seed {seed}");
            for place in &tree.places {
                let time = |hash: &str| history.commits[hash[1..].parse::<usize>().unwrap()].0;
                let all: Vec<_> = place.twigs.iter().chain(&place.folded).collect();
                assert!(
                    all.is_sorted_by_key(|twig| (Reverse(time(twig.shows)), &twig.names)),
                    "seed {seed}"
                );
            }

            // No branch is lost, and none is there twice.
            let mut there: Vec<&str> = Vec::new();
            for place in &tree.places {
                assert!(place.twigs.len() <= MOST_AT_ONE_PLACE);
                assert!(place.folded.is_empty() || place.twigs.len() == MOST_AT_ONE_PLACE - 1);
                folded += place.folded.len();
                there.extend(
                    place
                        .twigs
                        .iter()
                        .chain(&place.folded)
                        .flat_map(|twig| &twig.names),
                );
            }
            for held in &tree.inside {
                inside += 1;
                there.extend(&held.names);
                let number = |hash: &str| hash[1..].parse::<usize>().unwrap();
                let (tip, holder) = (number(held.tip), number(held.holder));
                assert!(history.all_in(holder).contains(&tip), "seed {seed}");
                if let Some(by) = held.by.map(number) {
                    let before = history.commits[by].1[0];
                    assert!(
                        history.path(holder, &Commits::new()).contains(&by),
                        "seed {seed}"
                    );
                    assert!(
                        history.all_in(by).contains(&tip) && !history.all_in(before).contains(&tip)
                    );
                }
            }
            let mine = format!("c{}", history.mine);
            let at_mine = history
                .heads
                .iter()
                .filter(|(_, tip)| *tip == history.mine && !main.contains(tip));
            there.extend(at_mine.map(|(name, _)| name.as_str()));
            there.sort_unstable();
            let all: Vec<&str> = history
                .heads
                .iter()
                .map(|(name, _)| name.as_str())
                .collect();
            assert_eq!(there, all, "seed {seed}, mine {mine}");
        });
    }
    let seen = [on_mine, folded, inside, no_line];
    assert!(
        seen.iter().all(|times| *times > 50),
        "too few of a kind: {seen:?}"
    );
}

/// Each twig but `without`, where it hangs, what it shows, and the order at one place.
fn standing(tree: &Tree<'_>, without: &str) -> Vec<(String, Vec<String>)> {
    let places = tree.places.iter().map(|place| {
        let twigs = place.twigs.iter().chain(&place.folded);
        let twigs = twigs.filter(|twig| !twig.names.contains(&without));
        (
            on(place),
            twigs
                .map(|twig| format!("{:?} {} {}", twig.names, twig.shows, twig.rows))
                .collect(),
        )
    });
    places
        .filter(|(_, twigs): &(_, Vec<_>)| !twigs.is_empty())
        .collect()
}

#[test]
fn a_commit_on_one_branch_moves_no_other() {
    let (mut on_twig, mut on_my_line, mut on_main) = (0, 0, 0);
    for seed in 0..HISTORIES {
        let mut dice = Dice(seed);
        let before = History::random(&mut dice);
        let branch = dice.below(before.heads.len());
        let (name, tip) = before.heads[branch].clone();
        // The checked-out branch stands on its commit alone, so that a commit there moves it alone.
        let shares = before.heads.iter().filter(|(_, at)| *at == tip).count() > 1;
        let is_mine = tip == before.mine;
        if shares || (is_mine && branch == 0) {
            continue;
        }
        let mut after = before.clone();
        after.commits.push((1_000, vec![tip]));
        let new = after.commits.len() - 1;
        after.heads[branch].1 = new;
        if is_mine {
            after.mine = new;
            on_my_line += 1;
        } else if branch == 0 {
            on_main += 1;
        } else {
            on_twig += 1;
        }
        let was = before.with_tree(|tree| standing(tree, &name));
        let is = after.with_tree(|tree| standing(tree, &name));
        assert_eq!(is, was, "seed {seed}, a commit on {name}");
    }
    let seen = [on_twig, on_my_line, on_main];
    assert!(
        seen.iter().all(|times| *times > 200),
        "too few of a kind: {seen:?}"
    );
}

/// `main` is c1 and c2; `topic` and `twin` stand on c3, made on c1.
const MAIN: &str = "2 c2 c1\n1 c1\n";
const PAST: &str = "3 c3 c1\n";
const HEADS: [(&str, &str); 3] = [("main", "c2"), ("twin", "c3"), ("topic", "c3")];

fn planted(mine: Option<&'static str>) -> Tree<'static> {
    let main = Main::of(Graph::read(MAIN), "c2");
    tree(&main, "c2", &Graph::read(PAST), &HEADS, mine)
}

#[test]
fn branches_at_one_commit_come_as_one_twig_with_every_name() {
    for mine in [Some("c2"), None] {
        let tree = planted(mine);
        assert!(tree.mine.is_empty() && tree.shown == 0 && tree.meets.is_none());
        assert_eq!(tree.places.len(), 1);
        let place = tree.places.first().unwrap();
        assert_eq!(place.on, On::Main("c1"));
        assert_eq!(place.twigs.first().unwrap().names, ["topic", "twin"]);
    }
}

#[test]
fn a_checked_out_commit_has_a_line_whether_a_branch_stands_on_it_or_not() {
    let main = Main::of(Graph::read(MAIN), "c2");
    let detached = tree(&main, "c2", &Graph::read(PAST), &HEADS[..1], Some("c3"));
    for tree in [planted(Some("c3")), detached] {
        assert_eq!((tree.mine, tree.meets), (vec!["c3"], Some("c1")));
        assert!(tree.places.is_empty());
    }
}

#[test]
fn with_no_default_branch_twigs_hang_on_my_line_or_on_nothing() {
    let main = Main::of(Graph::read(""), "");
    let past = Graph::read("5 c5\n4 c4 c1\n3 c3 c1\n1 c1\n");
    let heads = [("alone", "c5"), ("mine", "c3"), ("topic", "c4")];
    let tree = tree(&main, "", &past, &heads, Some("c3"));
    assert_eq!((tree.mine, tree.meets), (vec!["c3", "c1"], None));
    let on: Vec<_> = tree.places.iter().map(|place| place.on).collect();
    assert_eq!(on, [On::Mine("c1"), On::Nothing]);
}
