//! The tree as the page draws it, and the last one of each repository, kept in memory.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use atlas_contract::{Budget, Count, wire};
use granted_vault::GrantedVault;

use super::graph::{At, Name};
use super::reading::Read;
use super::repository::{Found, Refs, find};
use super::{Inside, On, Own, Place, Row, Twig};
use crate::repo::find_repo_root;
use crate::repository_history::{GitPastCommit, PAGE, commits_named};
use crate::repository_refs::Asked;
use crate::repository_refs::past_default::read_name;

/// The branches as twigs beside two lines, the trunk and the checked-out branch's.
#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) struct DrawnTree {
    /// `null` before the first commit of the checked-out branch where no default branch is known.
    trunk: Option<TreeTrunk>,
    /// `null` before the first commit.
    mine: Option<MyLine>,
    /// Those on my line from its newest row down, then those on the trunk, then the rest.
    places: Vec<TreePlace>,
    /// Every branch without a twig but those that `trunk` and `mine` name.
    inside: Vec<BranchInside>,
    /// By hash: the listed rows of the trunk and of my line, what each twig shows, and the merges that
    /// brought a branch in.
    commits: BTreeMap<String, GitPastCommit>,
    /// The branches whose commit this computer lacks.
    left_out: Count,
}

#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) struct TreeTrunk {
    /// The default branch, else the checked-out one; `null` when that is a detached head.
    name: Option<String>,
    /// What it is read at: `origin/main`, or `main` for the local one. `null` without a default branch.
    against: Option<String>,
    /// The same as my line's where the trunk itself is checked out.
    hash: String,
    /// The local branches at that commit.
    names: Vec<String>,
    /// Its first 30 commits. `git_repository_history` gives those below, from `hash` on.
    rows: Vec<String>,
    /// Whether there are more. How many is not told, as that takes the whole history.
    more: bool,
}

/// What a line has below the rows that are shown.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Below {
    /// 0 where nothing is left to open. A merge that brought nothing new has no row, so this is no
    /// number of commits.
    rows: Count,
    /// Every commit below, merges too, those without a row and those that a merge there brought. `null`
    /// where the history was not read so far.
    commits: Option<Count>,
}

impl Below {
    fn of(rows: &[(Name, Option<u64>, u64)], is_cut: bool) -> Self {
        let commits = rows.iter().map(|(_, _, commits)| commits).sum();
        Self {
            rows: Count::of(rows.len() as u64),
            commits: (!is_cut).then(|| Count::of(commits)),
        }
    }
}

#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) struct MyLine {
    /// `null` when no branch is checked out.
    checked_out: Option<String>,
    hash: String,
    /// The local branches at that commit.
    names: Vec<String>,
    /// The rows that stand without a press: five, up to eight where twigs hang lower. Empty where the
    /// trunk holds them all.
    rows: Vec<String>,
    /// Every commit it holds that the trunk does not, merges too, as `git rev-list --count` tells it.
    /// `null` where the history was not read so far: the page draws no number then.
    commits: Option<Count>,
    /// What stands below `rows`, which `branch_line` gives.
    below: Below,
    /// The commit of the trunk where its line ends: the newest it holds, or the one that brought it in.
    /// `null` where the two share none.
    meets: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) struct TreePlace {
    on: TreeRow,
    /// Newest first: up to four, or three where some are folded.
    twigs: Vec<BranchTwig>,
    folded: Vec<BranchTwig>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum TreeRow {
    Mine {
        hash: String,
    },
    /// A commit of its first-parent path, which may be a merge that brought nothing.
    Trunk {
        hash: String,
    },
    /// They share no commit with either line.
    Nothing,
    /// The history was not read so far: it is very long, or a shallow clone.
    Unknown,
}

#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) struct BranchTwig {
    /// Every branch at this commit.
    names: Vec<String>,
    hash: String,
    /// The newest commit made on it that is no merge; of a branch of merges alone, its newest row.
    shows: String,
    /// Every commit that it holds and neither line does, merges too. `null` where the history was not
    /// read so far: the page draws no number then.
    commits: Option<Count>,
    /// How many rows it opens to, the one of `shows` among them, which `branch_line` gives. A merge that
    /// brought nothing new has none, so this is no number of commits.
    rows: Count,
}

#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) struct BranchInside {
    /// Every branch at this commit.
    names: Vec<String>,
    hash: String,
    /// The branch that holds it, the first to take it in; `null` for a detached head.
    holder: Option<String>,
    /// The commit of that branch that brought it; `null` where its own line goes through it.
    by: Option<String>,
}

#[cfg(test)]
mod tests;

/// The rows that a line opens to, by the names of their commits.
type Lines = HashMap<Name, Line>;

/// The rows of a line: a commit, what it brought, and every commit the row stands for.
#[derive(Clone)]
struct Line {
    rows: Vec<(Name, Option<u64>, u64)>,
    is_cut: bool,
}

struct Kept {
    printed: String,
    /// It says the same for as long as no ref moves. Not where time ran out, and not in a shallow clone,
    /// where more of the history may come without that.
    is_final: bool,
    read: Read,
    lines: Lines,
    tree: DrawnTree,
}

type Seat = Arc<Mutex<Option<Kept>>>;

/// Of the repositories asked last, the newest at the end.
static KEPT: Mutex<Vec<(PathBuf, Seat)>> = Mutex::new(Vec::new());
const MOST_KEPT: usize = 4;

fn seat_of(repo_root: &Path) -> Seat {
    let mut kept = KEPT.lock().unwrap_or_else(PoisonError::into_inner);
    let at = kept.iter().position(|(root, _)| root == repo_root);
    let seat = at.map_or_else(
        || (repo_root.to_path_buf(), Seat::default()),
        |at| kept.remove(at),
    );
    let answer = Arc::clone(&seat.1);
    kept.push(seat);
    if kept.len() > MOST_KEPT {
        kept.remove(0);
    }
    answer
}

/// `None` outside a repository and before its first commit.
pub(crate) fn branch_tree(
    vault: &GrantedVault,
    budget: &Budget,
) -> Result<Option<DrawnTree>, String> {
    // Where nothing moved these two are all of Git that is asked, side by side.
    let (repo_root, refs) = std::thread::scope(|scope| {
        let refs = scope.spawn(|| {
            Refs::read(&Asked {
                repo_root: vault,
                budget,
            })
        });
        let repo_root = find_repo_root(vault);
        (repo_root, refs.join())
    });
    let Some(repo_root) = repo_root? else {
        return Ok(None);
    };
    let mut refs = refs.unwrap_or_else(|panic| std::panic::resume_unwind(panic))?;
    let git = Asked {
        repo_root: &repo_root,
        budget,
    };
    let seat = seat_of(&repo_root);
    let mut kept = seat.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(same) = kept
        .as_ref()
        .filter(|kept| kept.is_final && kept.printed == refs.printed)
    {
        return Ok(Some(same.tree.clone()));
    }
    let mut before = kept.take().map(|kept| kept.read);
    // A ref that moved between two questions is met once; the second time it is an error.
    for _ in 0..2 {
        if let Some(found) = find(&git, refs, before.take())? {
            *kept = Kept::of(&git, found)?;
            return Ok(kept.as_ref().map(|kept| kept.tree.clone()));
        }
        refs = Refs::read(&git)?;
    }
    Err(atlas_contract::coded_error::coded(
        "git-command-failed",
        "rev-list",
    ))
}

/// The rows of a line after `skip`, up to `take` and never more than 200, and what is below them; `None`
/// where `hash` is no longer the newest commit of a line of the tree that was answered last.
pub(crate) fn branch_line(
    vault: &GrantedVault,
    hash: &str,
    skip: u32,
    take: u32,
) -> Result<Option<(Vec<GitPastCommit>, Below)>, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(None);
    };
    let seat = seat_of(&repo_root);
    let line = {
        let kept = seat.lock().unwrap_or_else(PoisonError::into_inner);
        let line = |kept: &Kept| kept.lines.get(&Name::read(hash)?).cloned();
        kept.as_ref().and_then(line)
    };
    let Some(line) = line else {
        return Ok(None);
    };
    let count = |it: u32| usize::try_from(it).unwrap_or(usize::MAX);
    let from = line.rows.get(count(skip)..).unwrap_or_default();
    let (page, below) = from.split_at(count(take).min(PAGE).min(from.len()));
    let mut commits = titles(&repo_root, page.iter().map(|(name, ..)| *name))?;
    let page = page.iter().filter_map(|(name, brought, _)| {
        let mut commit = commits.remove(&name.to_string())?;
        commit.brought = brought.map(Count::of);
        Some(commit)
    });
    Ok(Some((page.collect(), Below::of(below, line.is_cut))))
}

fn titles(
    repo_root: &Path,
    names: impl Iterator<Item = Name>,
) -> Result<BTreeMap<String, GitPastCommit>, String> {
    let names: BTreeSet<Name> = names.collect();
    let asked: String = names.iter().map(|name| format!("{name}\n")).collect();
    let commits = commits_named(repo_root, &asked)?.into_iter();
    Ok(commits
        .map(|commit| (commit.hash.clone(), commit))
        .collect())
}

impl Kept {
    /// `None` before the first commit of any branch.
    fn of(git: &Asked<'_>, found: Found) -> Result<Option<Self>, String> {
        let Found {
            mut read,
            refs,
            default,
            left_out,
        } = found;
        if read.tips.all().next().is_none() {
            return Ok(None);
        }
        let tree = read.tree();
        let name = |at: At| read.graph.name(at);
        let text = |at: At| name(at).map(|it| it.to_string()).unwrap_or_default();
        let shown_rows = || {
            tree.trunk
                .iter()
                .chain(tree.mine.rows.iter().take(tree.shown))
        };
        let twigs = || {
            tree.places
                .iter()
                .flat_map(|it| it.twigs.iter().chain(&it.folded))
        };
        let titled = shown_rows()
            .map(|row| row.at)
            .chain(twigs().map(|twig| twig.shows));
        let titled = titled.chain(tree.inside.iter().filter_map(|inside| inside.by));
        let titled: BTreeSet<Name> = titled.filter_map(name).collect();
        let (commits, is_shallow) = std::thread::scope(|scope| {
            let is_shallow =
                scope.spawn(|| tree.reaches_a_first_commit && git.is_shallow().unwrap_or(true));
            let commits = titles(git.repo_root, titled.into_iter());
            (commits, is_shallow.join().unwrap_or(true))
        });
        let mut commits = commits?;
        for row in shown_rows() {
            if let Some(commit) = commits.get_mut(&text(row.at)) {
                commit.brought = row.brought.map(Count::of);
            }
        }

        let rows = |rows: &[Row]| -> Vec<String> { rows.iter().map(|row| text(row.at)).collect() };
        let at = |tip: Option<Name>| -> Vec<String> {
            let heads = read
                .tips
                .heads
                .iter()
                .filter(|(_, name)| Some(*name) == tip);
            heads.map(|(branch, _)| branch.clone()).collect()
        };
        let trunk_name = default.as_ref().map(|default| default.branch.clone());
        let trunk_name = trunk_name.or_else(|| refs.checked_out.clone());
        let is_mine_cut = read.is_cut && tree.meets.is_none();
        let line_of = |own: &Own, is_cut: bool| {
            let rows = own.rows.iter();
            let rows = rows.filter_map(|row| Some((name(row.at)?, row.brought, row.commits)));
            Line {
                rows: rows.collect(),
                is_cut,
            }
        };
        let trunk = read.tips.trunk.map(|tip| TreeTrunk {
            name: trunk_name.clone(),
            against: default
                .as_ref()
                .map(|default| read_name(&default.reference)),
            hash: tip.to_string(),
            names: at(Some(tip)),
            rows: rows(&tree.trunk),
            more: tree.trunk_goes_on,
        });
        let mine = read.tips.mine.map(|tip| MyLine {
            checked_out: refs.checked_out.clone(),
            hash: tip.to_string(),
            names: at(Some(tip)),
            rows: rows(tree.mine.rows.get(..tree.shown).unwrap_or_default()),
            commits: (!is_mine_cut).then(|| Count::of(tree.mine.commits)),
            below: Below::of(
                line_of(&tree.mine, false)
                    .rows
                    .get(tree.shown..)
                    .unwrap_or_default(),
                is_mine_cut,
            ),
            meets: tree.meets.map(text),
        });
        let twig = |twig: &Twig| BranchTwig {
            names: twig.names.clone(),
            hash: text(twig.tip),
            shows: text(twig.shows),
            commits: (!twig.is_cut).then(|| Count::of(twig.own.commits)),
            rows: Count::of(twig.own.rows.len() as u64),
        };
        let place = |place: &Place| {
            let on = match place.on {
                On::Mine(row) => TreeRow::Mine { hash: text(row) },
                On::Trunk(row) => TreeRow::Trunk { hash: text(row) },
                On::Nothing if !is_shallow => TreeRow::Nothing,
                On::Nothing | On::Unknown => TreeRow::Unknown,
            };
            TreePlace {
                on,
                twigs: place.twigs.iter().map(twig).collect(),
                folded: place.folded.iter().map(twig).collect(),
            }
        };
        let inside = |inside: &Inside| {
            let holder = name(inside.holder);
            BranchInside {
                names: inside.names.clone(),
                hash: text(inside.tip),
                holder: if holder == read.tips.trunk {
                    trunk_name.clone()
                } else if holder == read.tips.mine {
                    refs.checked_out.clone()
                } else {
                    at(holder).into_iter().next()
                },
                by: inside.by.map(text),
            }
        };
        let drawn = DrawnTree {
            trunk,
            mine,
            places: tree.places.iter().map(place).collect(),
            inside: tree.inside.iter().map(inside).collect(),
            commits,
            left_out: Count::of(left_out as u64),
        };
        let lines =
            twigs().filter_map(|twig| Some((name(twig.tip)?, line_of(&twig.own, twig.is_cut))));
        let lines = lines.chain(
            read.tips
                .mine
                .map(|tip| (tip, line_of(&tree.mine, is_mine_cut))),
        );
        Ok(Some(Self {
            lines: lines.collect(),
            is_final: !read.is_cut && !is_shallow,
            printed: refs.printed,
            tree: drawn,
            read,
        }))
    }
}
