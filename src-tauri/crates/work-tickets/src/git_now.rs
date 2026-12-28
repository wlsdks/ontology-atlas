//! What Git says of the work of a ticket: the commits made in it, and whether main has them. It is only
//! asked, and nothing it says is written here.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use hardened_git::{CommitId, GitRunError, HeadMove, head_moves};

use crate::additions::WorkPlace;
use crate::kept_text::at_seconds;
use crate::place::{asked, worktrees};
use crate::state::GitSays;
use crate::store::TicketStore;
use crate::ticket::{Landed, Ticket};

const HEADS: &str = "refs/heads/";
const REMOTE: &str = "refs/remotes/origin/";
/// Where `origin/HEAD` names no branch.
const MAIN_NAMES: [&str; 2] = ["main", "master"];
/// The commits of main one ticket is held against, the newest: 58 ms each in a repository of 14,000 files.
const LANDINGS_LOOKED_AT: usize = 64;
/// More names than this do not go on a command line, and main is looked through whole.
const MOST_NAMES: usize = 400;

pub struct GitNow {
    folder: std::path::PathBuf,
    /// The full names main has: here, and as last fetched.
    main_line: Vec<String>,
    main_tips: Vec<String>,
    /// Each with its newest commit.
    branches: HashMap<String, String>,
    worktrees: Vec<WorkPlace>,
}

/// One commit of main.
struct OfMain {
    commit: String,
    tree: String,
    at: i64,
    first_parent: Option<String>,
}

impl GitNow {
    pub fn of(store: &TicketStore) -> Result<Self, GitRunError> {
        let folder = store.top().to_path_buf();
        let remotes = ["HEAD", "main", "master"].map(|name| format!("{REMOTE}{name}"));
        let format = "--format=%(refname) %(objectname) %(symref)";
        let mut args = vec!["for-each-ref", format, HEADS];
        args.extend(remotes.iter().map(String::as_str));
        let printed = asked(&folder, &args, None)?.unwrap_or_default();
        let mut tips: HashMap<&str, &str> = HashMap::new();
        let mut default = None;
        for row in printed.lines() {
            let mut fields = row.split(' ');
            let (Some(name), Some(tip)) = (fields.next(), fields.next()) else {
                continue;
            };
            match fields.next().filter(|leads_to| !leads_to.is_empty()) {
                Some(leads_to) if name == remotes[0] => {
                    default = leads_to.strip_prefix(REMOTE);
                    tips.insert(leads_to, tip);
                }
                _ => {
                    tips.insert(name, tip);
                }
            }
        }
        let names_of = |branch: &str| [format!("{HEADS}{branch}"), format!("{REMOTE}{branch}")];
        let main_line = default.into_iter().chain(MAIN_NAMES).find_map(|branch| {
            let mut names = names_of(branch).to_vec();
            names.retain(|name| tips.contains_key(name.as_str()));
            (!names.is_empty()).then_some(names)
        });
        let main_line = main_line.unwrap_or_default();
        let mut main_tips: Vec<String> = Vec::new();
        for tip in main_line.iter().filter_map(|name| tips.get(name.as_str())) {
            if !main_tips.iter().any(|known| known == tip) {
                main_tips.push((*tip).to_string());
            }
        }
        let branches = tips.iter().filter_map(|(name, tip)| {
            let branch = name.strip_prefix(HEADS)?;
            Some((branch.to_string(), (*tip).to_string()))
        });
        Ok(Self {
            branches: branches.collect(),
            worktrees: worktrees(&folder)?,
            main_line,
            main_tips,
            folder,
        })
    }

    /// The full names main has: here, and as last fetched.
    pub fn main_line(&self) -> &[String] {
        &self.main_line
    }

    /// The newest commits of main.
    pub fn main_tips(&self) -> &[String] {
        &self.main_tips
    }

    pub fn worktrees(&self) -> &[WorkPlace] {
        &self.worktrees
    }

    fn lines(&self, args: &[&str], stdin: Option<&[u8]>) -> Result<Vec<String>, GitRunError> {
        let printed = asked(&self.folder, args, stdin)?.unwrap_or_default();
        Ok(printed.lines().map(str::to_string).collect())
    }

    /// What Git says of each of `tickets`, in their order. A branch follows the newest ticket among them
    /// that stands on it.
    pub fn says(&self, tickets: &[&Ticket]) -> Vec<GitSays> {
        let commits = tickets.iter().filter_map(|ticket| ticket.commit.as_deref());
        let Ok(in_main) = self.in_main(&commits.collect()) else {
            return vec![GitSays::NotKnown; tickets.len()];
        };
        let mut followed: HashMap<(Option<&str>, Option<&Path>), &Ticket> = HashMap::new();
        for ticket in tickets {
            let newest = followed.entry(place_of(ticket)).or_insert(ticket);
            if (ticket.began, ticket.number) > (newest.began, newest.number) {
                *newest = ticket;
            }
        }
        let says = tickets.iter().map(|ticket| GitSays::Known {
            is_in_main: ticket
                .commit
                .as_deref()
                .is_some_and(|commit| in_main.contains(commit)),
            is_there: self.is_there(ticket),
            is_followed: followed
                .get(&place_of(ticket))
                .is_some_and(|newest| newest.number == ticket.number),
        });
        says.collect()
    }

    /// Whether main has the work of `ticket`, looked at as it stands now.
    pub(crate) fn has_landed(&self, ticket: &Ticket) -> bool {
        let made = self.newest_made(ticket).ok().flatten();
        let newest = made.as_deref().or(ticket.commit.as_deref());
        let Some(newest) = newest else {
            return false;
        };
        let is_in_main = self.in_main(&HashSet::from([newest]));
        is_in_main.is_ok_and(|found| !found.is_empty())
            || matches!(self.squashed_as(newest, None), Ok(Some(_)))
    }

    fn is_there(&self, ticket: &Ticket) -> bool {
        match &ticket.branch {
            Some(branch) => self.branches.contains_key(branch),
            None => self.worktree_of(ticket).is_some(),
        }
    }

    fn worktree_of(&self, ticket: &Ticket) -> Option<&WorkPlace> {
        let folder = ticket.folder.as_deref()?;
        let is_its_own = |place: &&WorkPlace| {
            place.branch == ticket.branch
                && (ticket.branch.is_some()
                    || confined_files::is_same_folder(&place.folder, folder))
        };
        self.worktrees.iter().find(is_its_own)
    }

    /// Those of `commits` that main has. One Git has cleared away is none of them.
    fn in_main<'a>(&self, commits: &HashSet<&'a str>) -> Result<HashSet<&'a str>, GitRunError> {
        if commits.is_empty() || self.main_tips.is_empty() {
            return Ok(HashSet::new());
        }
        let mut asks = String::new();
        for commit in commits {
            asks.push_str(commit);
            asks.push('\n');
        }
        let there = self.lines(&["cat-file", "--batch-check"], Some(asks.as_bytes()))?;
        let there = there.iter().filter_map(|row| row.split_once(' '));
        let there: HashSet<&str> = there
            .filter(|(_, what)| what.starts_with("commit "))
            .map(|(commit, _)| commit)
            .collect();
        for tip in &self.main_tips {
            asks.push('^');
            asks.push_str(tip);
            asks.push('\n');
        }
        let args = ["rev-list", "--ignore-missing", "--stdin"];
        let outside = self.lines(&args, Some(asks.as_bytes()))?;
        let outside: HashSet<&str> = outside.iter().map(String::as_str).collect();
        let is_in = |commit: &&&str| there.contains(**commit) && !outside.contains(**commit);
        Ok(commits.iter().filter(is_in).copied().collect())
    }

    /// The newest commit made in the work of `ticket` since it began, told by the log of its worktree;
    /// where the branch stands in none, by the log of the branch. None of a branch that only moved to
    /// what others made.
    pub fn newest_made(&self, ticket: &Ticket) -> Result<Option<String>, GitRunError> {
        let branch = ticket.branch.as_ref().map(|name| format!("{HEADS}{name}"));
        let (folder, name, tip) = match (self.worktree_of(ticket), &branch) {
            (Some(place), _) => (place.folder.as_path(), "HEAD", place.start.clone()),
            (None, Some(name)) => {
                let tip = ticket.branch.as_ref().and_then(|it| self.branches.get(it));
                (self.folder.as_path(), name.as_str(), tip.cloned())
            }
            (None, None) => return Ok(None),
        };
        let Some(tip) = tip else {
            return Ok(None);
        };
        let moves = head_moves(name, |args| {
            asked(folder, args, None).map(|printed| printed.map(String::into_bytes))
        })?;
        for made in moves_since(&moves, ticket).filter(|row| row.is_made()) {
            // A commit made on another branch here, or thrown away since, is none of this work.
            if self.is_ancestor(&made.commit, &tip)? {
                return Ok(Some(made.commit.clone()));
            }
        }
        Ok(None)
    }

    fn is_ancestor(&self, older: &str, newer: &str) -> Result<bool, GitRunError> {
        let args = ["merge-base", "--is-ancestor", older, newer];
        Ok(asked(&self.folder, &args, None)?.is_some())
    }

    /// The commit of main that has the work of `ticket`, by its recorded `commit`: the merge that brought it,
    /// or a commit of main that has all its changes, as a squash and a rebase on the server leave one.
    /// The second is found only while main has not moved on from it, so it is to be written down when seen.
    /// `seen` are the tips of main that were looked through before.
    pub fn landed(&self, ticket: &Ticket, seen: &[String]) -> Result<Option<Landed>, GitRunError> {
        let Some(commit) = ticket.commit.as_deref() else {
            return Ok(None);
        };
        match self.merged_as(commit)? {
            None => self.squashed_as(commit, Some(seen)),
            merged => Ok(merged),
        }
    }

    fn of_main(&self, args: &[&str]) -> Result<Vec<OfMain>, GitRunError> {
        let mut asks = vec!["log", "--first-parent", "--format=%H %T %ct %P"];
        asks.extend(args);
        let rows = self.lines(&asks, None)?;
        let rows = rows.iter().filter_map(|row| {
            let mut fields = row.split(' ');
            Some(OfMain {
                commit: fields.next()?.to_string(),
                tree: fields.next()?.to_string(),
                at: fields.next()?.parse().ok()?,
                first_parent: fields.next().map(str::to_string),
            })
        });
        Ok(rows.collect())
    }

    fn merged_as(&self, commit: &str) -> Result<Option<Landed>, GitRunError> {
        for tip in &self.main_tips {
            if !self.is_ancestor(commit, tip)? {
                continue;
            }
            let range = format!("{commit}..{tip}");
            let having = self.lines(&["rev-list", "--ancestry-path", &range], None)?;
            let having: HashSet<&str> = having.iter().map(String::as_str).collect();
            let of_main = self.of_main(&[&range, "--"])?;
            let oldest = of_main
                .iter()
                .rfind(|it| having.contains(it.commit.as_str()));
            let is_brought = |it: &&OfMain| it.first_parent.as_deref() != Some(commit);
            return Ok(match oldest.filter(is_brought) {
                Some(merge) => Some(landed_as(merge)),
                // It was made on main, or main was moved up to it.
                None => self
                    .of_main(&["--max-count=1", commit, "--"])?
                    .first()
                    .map(landed_as),
            });
        }
        Ok(None)
    }

    /// The oldest commit of main that merging `commit` into would leave as it is.
    fn squashed_as(
        &self,
        commit: &str,
        seen: Option<&[String]>,
    ) -> Result<Option<Landed>, GitRunError> {
        for tip in &self.main_tips {
            let Some(fork) = self.lines(&["merge-base", tip, commit], None)?.pop() else {
                continue;
            };
            let args = [
                "diff",
                "--name-only",
                "-z",
                "--no-renames",
                &fork,
                commit,
                "--",
            ];
            let changed = asked(&self.folder, &args, None)?.unwrap_or_default();
            let changed: Vec<String> = changed.split_terminator('\0').map(str::to_string).collect();
            if changed.is_empty() {
                continue;
            }
            let most = format!("--max-count={LANDINGS_LOOKED_AT}");
            let mut args = vec![most.as_str(), tip.as_str(), "--not", commit];
            args.extend(seen.unwrap_or_default().iter().map(String::as_str));
            args.push("--");
            if changed.len() <= MOST_NAMES {
                args.extend(changed.iter().map(String::as_str));
            }
            for candidate in self.of_main(&args)?.iter().rev() {
                let merge = ["merge-tree", "--write-tree", &candidate.commit, commit];
                // A Git before 2.38 refuses, and a conflict is no landing.
                let merged = self.lines(&merge, None)?;
                if merged.first() == Some(&candidate.tree) {
                    return Ok(Some(landed_as(candidate)));
                }
            }
        }
        Ok(None)
    }
}

fn landed_as(of_main: &OfMain) -> Landed {
    Landed {
        commit: of_main.commit.clone(),
        at: Some(at_seconds(of_main.at)),
    }
}

/// What a ticket follows: its branch, or its folder where that has none.
fn place_of(ticket: &Ticket) -> (Option<&str>, Option<&Path>) {
    match ticket.branch.as_deref() {
        Some(branch) => (Some(branch), None),
        None => (None, ticket.folder.as_deref()),
    }
}

/// The rows above the one the work began at.
fn moves_since<'a>(moves: &'a [HeadMove], ticket: &Ticket) -> impl Iterator<Item = &'a HeadMove> {
    let began = ticket.began.epoch_ms() / 1000;
    let start = ticket.start.clone().and_then(|it| CommitId::new(&it));
    moves.iter().take_while(move |row| {
        let is_start = start.as_ref().is_some_and(|it| it.as_str() == row.commit);
        row.at > began || (row.at == began && !is_start)
    })
}
