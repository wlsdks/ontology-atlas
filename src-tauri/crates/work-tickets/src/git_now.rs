//! What Git says of the work of a ticket: the commits made in it, and whether main has them. It is only
//! asked, and nothing it says is written here.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use atlas_contract::Moment;
use hardened_git::{CommitId, GitRunError, HeadMove, head_moves};
use main_line::{
    HEADS, InMain, MainLine, ORIGIN, OfMain, Question, USUAL_NAMES, in_main, named_by_origin,
};

use crate::additions::{GitFacts, WorkPlace};
use crate::kept_text::{at_seconds, now};
use crate::place::{Asking, worktrees};
use crate::state::GitSays;
use crate::store::TicketStore;
use crate::ticket::{Landed, Ticket};

pub struct GitNow {
    git: Asking,
    folder: std::path::PathBuf,
    /// The full names main has: here, and as last fetched.
    main_line: Vec<String>,
    /// Where the repository keeps its objects.
    objects: PathBuf,
    main_tips: Vec<String>,
    /// Each with its newest commit.
    branches: HashMap<String, String>,
    worktrees: Vec<WorkPlace>,
    /// The log of each name of main, read once the first landing is dated by it.
    main_moves: OnceLock<Vec<Vec<HeadMove>>>,
}

impl GitNow {
    pub fn of(store: &TicketStore) -> Result<Self, GitRunError> {
        let git = store.git();
        let folder = store.top().to_path_buf();
        let named = named_by_origin(|args| git.asked(&folder, args, None))?;
        let on_origin: Vec<String> = named
            .as_deref()
            .into_iter()
            .chain(USUAL_NAMES)
            .map(|branch| format!("{ORIGIN}{branch}"))
            .collect();
        let mut args = vec!["for-each-ref", "--format=%(refname) %(objectname)", HEADS];
        args.extend(on_origin.iter().map(String::as_str));
        let printed = git.asked(&folder, &args, None)?;
        let printed = printed.unwrap_or_default();
        let tips: HashMap<&str, &str> = printed
            .lines()
            .filter_map(|row| row.split_once(' '))
            .collect();
        let main_line =
            MainLine::first_there(named, |name| tips.get(name).map(ToString::to_string));
        let main_tips = main_line.as_ref().map_or_default(MainLine::tips);
        let branches = tips.iter().filter_map(|(name, tip)| {
            let branch = name.strip_prefix(HEADS)?;
            Some((branch.to_string(), (*tip).to_string()))
        });
        Ok(Self {
            branches: branches.collect(),
            worktrees: worktrees(git, &folder, store.shared())?,
            objects: store.shared().join("objects"),
            git,
            main_line: main_line.as_ref().map_or_default(MainLine::names),
            main_tips,
            main_moves: OnceLock::new(),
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
        let printed = self
            .git
            .asked(&self.folder, args, stdin)?
            .unwrap_or_default();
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
            if ticket.order() > newest.order() {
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

    /// The newest commit of `ticket` and what brought it into main, looked at as it stands now. `None`
    /// where main has not all of it.
    pub(crate) fn landed_now(&self, ticket: &Ticket) -> Result<Option<GitFacts>, GitRunError> {
        let made = self.newest_made(ticket)?;
        let Some(commit) = made.or_else(|| ticket.commit.clone()) else {
            return Ok(None);
        };
        let landed = self.landing_of(&commit, &[])?.known();
        Ok(landed.map(|landed| GitFacts {
            base: None,
            commit: Some(commit),
            landed: Some(landed),
        }))
    }

    /// The worktree in the folder of `ticket`, when another branch was checked out there that has all its
    /// commits, and its own branch stands in no worktree. It is none on main, in the middle of a rebase, or
    /// once main has the work: then the branch is the next work's.
    pub(crate) fn went_on_in(&self, ticket: &Ticket) -> Result<Option<&WorkPlace>, GitRunError> {
        let here = ticket.folder.as_deref().and_then(|folder| {
            let mut worktrees = self.worktrees.iter();
            worktrees.find(|place| confined_files::is_same_folder(&place.folder, folder))
        });
        let Some(place) = here.filter(|place| place.branch.is_some()) else {
            return Ok(None);
        };
        let is_main = |branch: &String| self.main_line.contains(&format!("{HEADS}{branch}"));
        if place.branch == ticket.branch
            || place.branch.as_ref().is_some_and(is_main)
            || self.worktree_of(ticket).is_some()
        {
            return Ok(None);
        }
        let made = self.newest_made(ticket)?;
        let newest = made.as_ref().or(ticket.commit.as_ref());
        let has_it = match (newest.or(ticket.start.as_ref()), &place.start) {
            (Some(commit), Some(tip)) => self.is_ancestor(commit, tip)?,
            (None, _) => true,
            (Some(_), None) => false,
        };
        let goes_on = has_it && self.landed_now(ticket)?.is_none();
        Ok(goes_on.then_some(place))
    }

    fn is_there(&self, ticket: &Ticket) -> bool {
        match &ticket.branch {
            Some(branch) => self.branches.contains_key(branch),
            None => self.worktree_of(ticket).is_some(),
        }
    }

    /// The worktree the work of `ticket` stands in now.
    pub fn worktree_of(&self, ticket: &Ticket) -> Option<&WorkPlace> {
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
        let Some(began) = ticket.began else {
            return Ok(None);
        };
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
            self.git
                .asked(folder, args, None)
                .map(|printed| printed.map(String::into_bytes))
        })?;
        for made in moves_since(&moves, ticket, began).filter(|row| row.is_made()) {
            // A commit made on another branch here, or thrown away since, is none of this work.
            if self.is_ancestor(&made.commit, &tip)? {
                return Ok(Some(made.commit.clone()));
            }
        }
        Ok(None)
    }

    /// Where the work of `place` began, and when its first commit was made: where its branch left main, or
    /// later, where it was made on other work. `None` before it has a commit of its own, and where no commit of
    /// main is known.
    pub fn went_on_from(&self, place: &WorkPlace) -> Result<Option<(String, Moment)>, GitRunError> {
        let Some(tip) = place
            .start
            .as_deref()
            .filter(|_| !self.main_tips.is_empty())
        else {
            return Ok(None);
        };
        let mut args = vec!["merge-base", tip];
        args.extend(self.main_tips.iter().map(String::as_str));
        let Some(fork) = self.lines(&args, None)?.pop() else {
            return Ok(None);
        };
        let begins = match self.made_at(place)? {
            Some(made) if self.is_ancestor(&fork, &made)? && self.is_ancestor(&made, tip)? => made,
            _ => fork,
        };
        let own = format!("{begins}..{tip}");
        let made = self.lines(&["log", "--first-parent", "--format=%ct", &own], None)?;
        let first = made.last().and_then(|at| at.parse().ok());
        Ok(first.map(|at| (begins, at_seconds(at))))
    }

    /// The commit the branch of `place` was made at. `None` where Git's log of it no longer says, and of one
    /// that came from origin under its own name, which began before it was here.
    fn made_at(&self, place: &WorkPlace) -> Result<Option<String>, GitRunError> {
        let Some(branch) = &place.branch else {
            return Ok(None);
        };
        let moves = head_moves(&format!("{HEADS}{branch}"), |args| {
            let printed = self.git.asked(&self.folder, args, None);
            printed.map(|it| it.map(String::into_bytes))
        })?;
        Ok(moves.last().and_then(|first| {
            let from = first.why.strip_prefix("branch: Created from ")?;
            let is_from_origin = from
                .strip_suffix(branch.as_str())
                .is_some_and(|it| it.ends_with("origin/"));
            (!is_from_origin).then(|| first.commit.clone())
        }))
    }

    /// The files that differ from the commit `ticket` began at, new ones too: what an earlier ticket of the
    /// same branch changed is not among them. `None` where that commit or the worktree is gone.
    pub fn changed_since_start(
        &self,
        ticket: &Ticket,
    ) -> Result<Option<HashSet<String>>, GitRunError> {
        let (Some(start), Some(place)) = (ticket.start.as_deref(), self.worktree_of(ticket)) else {
            return Ok(None);
        };
        self.differs_from(place, start)
    }

    /// [`Self::changed_since_start`] without what only main changed: a file as main has it is main's. Main
    /// that has commits of this work itself cannot tell them apart, and takes nothing away.
    pub fn changed_beside_main(
        &self,
        ticket: &Ticket,
    ) -> Result<Option<HashSet<String>>, GitRunError> {
        let changed = self.changed_since_start(ticket)?;
        let (Some(mut changed), Some(place)) = (changed, self.worktree_of(ticket)) else {
            return Ok(None);
        };
        let made = self.newest_made(ticket)?;
        for tip in &self.main_tips {
            let has_the_work = match &made {
                Some(made) => self.is_ancestor(made, tip)?,
                None => false,
            };
            if !has_the_work && let Some(differs) = self.differs_from(place, tip)? {
                changed.retain(|name| differs.contains(name));
            }
        }
        Ok(Some(changed))
    }

    /// The files of a worktree that are not as `commit` has them, new ones too.
    fn differs_from(
        &self,
        place: &WorkPlace,
        commit: &str,
    ) -> Result<Option<HashSet<String>>, GitRunError> {
        let differ = ["diff", "--name-only", "-z", "--no-renames", commit, "--"];
        let Some(differ) = self.git.asked(&place.folder, &differ, None)? else {
            return Ok(None);
        };
        let new = ["ls-files", "-z", "--others", "--exclude-standard"];
        let new = self
            .git
            .asked(&place.folder, &new, None)?
            .unwrap_or_default();
        let names = differ
            .split_terminator('\0')
            .chain(new.split_terminator('\0'));
        Ok(Some(names.map(str::to_string).collect()))
    }

    fn is_ancestor(&self, older: &str, newer: &str) -> Result<bool, GitRunError> {
        let args = ["merge-base", "--is-ancestor", older, newer];
        Ok(self.git.asked(&self.folder, &args, None)?.is_some())
    }

    /// The commit of main that has the work of `ticket`, by its recorded `commit`: the merge that brought it,
    /// or a commit of main that has all its changes, as a squash and a rebase on the server leave one.
    /// The second is looked for among main's newest commits alone, so it is to be written down when seen.
    /// `seen` are the tips of main that were looked through before.
    pub fn landed(&self, ticket: &Ticket, seen: &[String]) -> Result<Landing, GitRunError> {
        let Some(commit) = ticket.commit.as_deref() else {
            return Ok(Landing::NotSeen);
        };
        self.landing_of(commit, seen)
    }

    /// Where main was moved up to the work, or to a merge of it made on another branch here, Git's time of that
    /// commit is when it was made, and main has it since later: since the log of main says so, and without a log
    /// only now is known to be late enough.
    fn landed_as(&self, commit: &str, of_main: &OfMain) -> Result<Landed, GitRunError> {
        let made_at = at_seconds(of_main.at_seconds);
        let mut moves = self.main_moves()?.iter().flatten();
        let may_be_own =
            |row: &HeadMove| row.at >= of_main.at_seconds && merged_up_to(&row.why).is_some();
        if of_main.commit != commit && !moves.any(may_be_own) {
            return Ok(Landed {
                commit: of_main.commit.clone(),
                at: Some(made_at),
            });
        }
        let came = self.came_to_main(&of_main.commit)?;
        let at = if of_main.commit == commit {
            Some(came.map_or_else(now, |came| at_seconds(came.at)))
        } else {
            let own = match came {
                Some(came) if self.is_up_to_own_branch(&came.why)? => Some(came),
                _ => None,
            };
            own.map(|came| at_seconds(came.at))
        };
        Ok(Landed {
            commit: of_main.commit.clone(),
            at: Some(at.map_or(made_at, |at| made_at.max(at))),
        })
    }

    /// `git merge` moved main up to a branch of this computer. A merge made elsewhere and fetched is as old as
    /// Git says.
    fn is_up_to_own_branch(&self, why: &str) -> Result<bool, GitRunError> {
        let Some(name) = merged_up_to(why) else {
            return Ok(false);
        };
        let remote = name.split('/').next().unwrap_or(name);
        let of_remote = format!("refs/remotes/{remote}/");
        let args = ["for-each-ref", "--count=1", &of_remote];
        let fetched = self.git.asked(&self.folder, &args, None)?;
        Ok(name != "FETCH_HEAD" && fetched.is_some_and(|refs| refs.is_empty()))
    }

    /// What brought `commit` to main first, by the logs of its names. O(log moves of main) questions, and none
    /// where main stood at that very commit.
    fn came_to_main(&self, commit: &str) -> Result<Option<&HeadMove>, GitRunError> {
        let mut first: Option<&HeadMove> = None;
        for moves in self.main_moves()? {
            let very = moves.iter().rposition(|row| row.commit == commit);
            let came = match very {
                Some(at) => Some(at),
                None => self.oldest_having(commit, moves)?,
            };
            let came = came.and_then(|at| moves.get(at));
            first = (first.into_iter().chain(came)).min_by_key(|row| row.at);
        }
        Ok(first)
    }

    fn main_moves(&self) -> Result<&[Vec<HeadMove>], GitRunError> {
        if let Some(read) = self.main_moves.get() {
            return Ok(read);
        }
        let logs = self.main_line.iter().map(|name| {
            head_moves(name, |args| {
                let printed = self.git.asked(&self.folder, args, None);
                printed.map(|it| it.map(String::into_bytes))
            })
        });
        let logs = logs.collect::<Result<_, _>>()?;
        Ok(self.main_moves.get_or_init(|| logs))
    }

    fn oldest_having(
        &self,
        commit: &str,
        moves: &[HeadMove],
    ) -> Result<Option<usize>, GitRunError> {
        let (mut having, mut lacking) = (0, moves.len());
        while having < lacking {
            let between = usize::midpoint(having, lacking);
            let has_it = match moves.get(between) {
                Some(row) => self.is_ancestor(commit, &row.commit)?,
                None => false,
            };
            if has_it {
                having = between + 1;
            } else {
                lacking = between;
            }
        }
        Ok(having.checked_sub(1))
    }

    fn landing_of(&self, commit: &str, seen: &[String]) -> Result<Landing, GitRunError> {
        let ask = |question: &Question<'_>| self.git.about_main(&self.folder, question);
        Ok(
            match in_main(&ask, &self.objects, &self.main_tips, seen, commit)? {
                InMain::Merged(of_main) | InMain::AsOtherCommits(of_main) => {
                    Landing::InMain(self.landed_as(commit, &of_main)?)
                }
                InMain::NotSeen | InMain::NothingOfItsOwn => Landing::NotSeen,
                InMain::NotKnown => Landing::NotKnown,
            },
        )
    }
}

/// What `git merge` moved a branch up to without a commit of its own.
fn merged_up_to(why: &str) -> Option<&str> {
    why.strip_prefix("merge ")?.strip_suffix(": Fast-forward")
}

/// Where the work of a ticket is in main.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Landing {
    InMain(Landed),
    NotSeen,
    /// Git could not tell: it is too old, or the two histories do not meet here.
    NotKnown,
}

impl Landing {
    pub fn known(self) -> Option<Landed> {
        match self {
            Self::InMain(landed) => Some(landed),
            Self::NotSeen | Self::NotKnown => None,
        }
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
fn moves_since<'a>(
    moves: &'a [HeadMove],
    ticket: &Ticket,
    began: Moment,
) -> impl Iterator<Item = &'a HeadMove> {
    let began = began.epoch_ms() / 1000;
    let start = ticket.start.clone().and_then(|it| CommitId::new(&it));
    moves.iter().take_while(move |row| {
        let is_start = start.as_ref().is_some_and(|it| it.as_str() == row.commit);
        row.at > began || (row.at == began && !is_start)
    })
}
