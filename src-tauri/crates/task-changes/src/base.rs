//! The commits a task's changes are counted from: the newest ones main has that the task did not make.
//!
//! What the task made is told by the log of its worktree's `HEAD`, which names each commit, merge and
//! rebase made there and outlives an amend, a reset and a rename of the branch. Of a task that did not
//! land, main has no such commit, and the answer is Git's own merge base. The commits of a task that
//! landed are stepped over to what they were made on. The commit the task began at counts as main's,
//! for it may have begun on another's work.
//!
//! Where several are left, none of which has the others, a file is the task's only when it differs
//! from each of them.
//!
//! The same is asked of what the worktree had before the branch was rewritten.
//!
//! What Git does not keep is not guessed in the task's favour: it shows too little then, and
//! [`Bases::may_hide_own_work`] says so.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::answer::Landed;
use crate::git::{Git, NoAnswer, text};

/// The most rows of a log that are looked through.
const MOST_MOVES: usize = 1000;

/// All that the answer hangs on: the same key has the same bases.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BaseKey {
    pub(crate) head: String,
    pub(crate) branch: Option<String>,
    pub(crate) began_at: Option<String>,
    /// The newest commit of each name the main branch has here and as last fetched.
    pub(crate) main_tips: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Bases {
    /// First those the branch has, then those it had before it was rewritten. Empty when nothing says where the branch began.
    pub(crate) commits: Vec<String>,
    pub(crate) may_hide_own_work: bool,
    pub(crate) landed: Landed,
}

/// What the logs of the worktree and of its branch say.
struct Made {
    here: HashSet<String>,
    start: Option<String>,
    /// The worktree's log reaches back to where the branch began.
    is_whole: bool,
}

/// Each commit with its parents.
type Parents = HashMap<String, Vec<String>>;

impl BaseKey {
    pub(crate) fn bases(&self, git: &Git, folder: &Path) -> Result<Bases, NoAnswer> {
        let made = self.made(git, folder)?;
        let mut of_main = self.main_tips.clone();
        of_main.extend(made.start.clone());
        if of_main.is_empty() {
            return Ok(Bases {
                commits: Vec::new(),
                may_hide_own_work: false,
                landed: Landed::NotSeen,
            });
        }
        let mut walk = Walk::new(git, folder, &self.head, &of_main, &made)?;
        let found = walk.newest_of_main(vec![self.head.clone()])?;
        let mut commits = newest_of(git, folder, found)?;
        // A rebase over a merge copies main's commits, and only the log tells that they were main's.
        let mut once = walk.newest_of_main(made.here.iter().cloned().collect())?;
        once.retain(|commit| !commits.contains(commit));
        if !once.is_empty() {
            once.sort_unstable();
            let all = commits.iter().cloned().chain(once).collect();
            let mut newest = newest_of(git, folder, all)?;
            newest.retain(|commit| !commits.contains(commit));
            commits.extend(newest);
        }
        let has_landed = walk.own.is_some();
        let mut may_hide_own_work = false;
        for base in commits
            .iter()
            .filter(|base| made.start.as_ref() != Some(*base))
        {
            may_hide_own_work |= !made.is_whole
                || made.is_in(git, folder, base)?
                || (has_landed && !made.others_have(git, folder, &of_main, base)?);
        }
        Ok(Bases {
            commits,
            may_hide_own_work,
            landed: walk.landed(&self.head),
        })
    }

    fn made(&self, git: &Git, folder: &Path) -> Result<Made, NoAnswer> {
        let here = log_of(git, folder, "HEAD")?;
        let of_the_branch = match &self.branch {
            Some(branch) => log_of(git, folder, &format!("refs/heads/{branch}"))?,
            None => Vec::new(),
        };
        let created = of_the_branch.last();
        let created = created.filter(|(_, why)| why.starts_with("branch: Created"));
        // The log of a second branch begins at what the task made in its first, and that is no start.
        let is_made_here = |commit: &String| {
            let mut rows = here.iter().chain(&of_the_branch);
            rows.any(|(made, why)| made == commit && is_made(why))
        };
        let mut start = None;
        for known in [self.began_at.as_ref(), created.map(|(commit, _)| commit)] {
            if let Some(commit) = known.filter(|commit| start.is_none() && !is_made_here(commit))
                && is_there(git, folder, commit)?
            {
                start = Some(commit.clone());
            }
        }
        // Git makes a worktree with a row that gives no reason.
        let first = here.last().filter(|(_, why)| why.is_empty());
        let is_whole = first.is_some_and(|(commit, _)| start.as_ref() == Some(commit));
        let rows = here.into_iter().chain(of_the_branch);
        let here = rows.filter(|(_, why)| is_made(why));
        Ok(Made {
            here: here.map(|(commit, _)| commit).collect(),
            start,
            is_whole,
        })
    }
}

struct Walk<'a> {
    git: &'a Git,
    folder: &'a Path,
    made: &'a Made,
    not_landed: Parents,
    /// Asked for once main has something that was made here.
    own: Option<Parents>,
}

impl<'a> Walk<'a> {
    fn new(
        git: &'a Git,
        folder: &'a Path,
        head: &str,
        of_main: &[String],
        made: &'a Made,
    ) -> Result<Self, NoAnswer> {
        let mut newest = vec![head.to_string()];
        newest.extend(made.here.iter().cloned());
        Ok(Self {
            git,
            folder,
            made,
            not_landed: history(git, folder, &newest, of_main)?,
            own: None,
        })
    }

    /// Down from `open`, past all that main does not have and all that was made here.
    fn newest_of_main(&mut self, mut open: Vec<String>) -> Result<Vec<String>, NoAnswer> {
        let mut seen = HashSet::new();
        let mut found = Vec::new();
        while let Some(commit) = open.pop() {
            if !seen.insert(commit.clone()) {
                continue;
            }
            let parents = if let Some(parents) = self.not_landed.get(&commit) {
                parents
            } else if self.made.here.contains(&commit) {
                let own = match &mut self.own {
                    Some(own) => own,
                    None => self.own.insert(self.made.parents(self.git, self.folder)?),
                };
                own.get(&commit).map_or(&[][..], Vec::as_slice)
            } else {
                found.push(commit);
                continue;
            };
            open.extend(parents.iter().rev().cloned());
        }
        Ok(found)
    }
}

impl Walk<'_> {
    /// What an amend left behind counts for nothing: the branch has it no more.
    fn landed(&self, head: &str) -> Landed {
        let is_in_main = |commit: &String| !self.not_landed.contains_key(commit);
        match (
            self.made.here.iter().any(is_in_main),
            self.not_landed.contains_key(head),
        ) {
            (false, _) => Landed::NotSeen,
            (true, true) => Landed::Partly,
            (true, false) => Landed::Whole,
        }
    }
}

impl Made {
    fn parents(&self, git: &Git, folder: &Path) -> Result<Parents, NoAnswer> {
        let mut asked = vec!["rev-list", "--no-walk", "--ignore-missing", "--parents"];
        asked.extend(self.here.iter().map(String::as_str));
        Ok(with_parents(&git.lines(folder, &asked)?))
    }

    /// Whether what was made here is in the history of `base`, which then hides it.
    fn is_in(&self, git: &Git, folder: &Path, base: &str) -> Result<bool, NoAnswer> {
        let known = history(git, folder, &[base.to_string()], self.start.as_slice())?;
        Ok(self.here.iter().any(|commit| known.contains_key(commit)))
    }

    /// Whether main has `base` by a way that does not lead through what was made here. Else the task
    /// may have brought it there, and with it a helper's work.
    fn others_have(
        &self,
        git: &Git,
        folder: &Path,
        of_main: &[String],
        base: &str,
    ) -> Result<bool, NoAnswer> {
        let newer = history(git, folder, of_main, &[base.to_string()])?;
        let mut seen = HashSet::new();
        let mut open: Vec<&str> = of_main.iter().map(String::as_str).collect();
        while let Some(commit) = open.pop() {
            if commit == base {
                return Ok(true);
            }
            if !self.here.contains(commit)
                && seen.insert(commit)
                && let Some(parents) = newer.get(commit)
            {
                open.extend(parents.iter().map(String::as_str));
            }
        }
        Ok(false)
    }
}

/// Whether a row of a log tells of a commit made there, and not of one that was moved to.
fn is_made(why: &str) -> bool {
    const ALWAYS: [&str; 4] = ["commit", "cherry-pick", "revert", "am"];
    /// The steps of a rebase, also of one that a pull runs, that write a commit.
    const STEPS: [&str; 7] = [
        "(pick)",
        "(reword)",
        "(edit)",
        "(squash)",
        "(fixup)",
        "(continue)",
        "(merge)",
    ];
    let (act, _) = why.split_once(": ").unwrap_or((why, ""));
    let mut words = act.split(' ');
    words.next().is_some_and(|word| ALWAYS.contains(&word))
        || words.next_back().is_some_and(|step| STEPS.contains(&step))
        || why.contains(": Merge made by ")
}

/// The commits stood at and why, the newest first; none where Git keeps no log or cannot read it.
fn log_of(git: &Git, folder: &Path, name: &str) -> Result<Vec<(String, String)>, NoAnswer> {
    let asked = [
        "log",
        "-g",
        &format!("--max-count={MOST_MOVES}"),
        "--format=%H %gs",
        name,
        "--",
    ];
    let (Some(0), printed) = git.ended(folder, &asked, None)? else {
        return Ok(Vec::new());
    };
    let rows = text(&printed);
    let rows = rows.lines().filter_map(|row| row.split_once(' '));
    Ok(rows
        .map(|(commit, why)| (commit.to_string(), why.to_string()))
        .collect())
}

/// What `newest` have in their history and `without` do not.
fn history(
    git: &Git,
    folder: &Path,
    newest: &[String],
    without: &[String],
) -> Result<Parents, NoAnswer> {
    let mut asked = vec!["rev-list", "--ignore-missing", "--parents"];
    asked.extend(newest.iter().map(String::as_str));
    asked.push("--not");
    asked.extend(without.iter().map(String::as_str));
    Ok(with_parents(&git.lines(folder, &asked)?))
}

fn with_parents(rows: &[String]) -> Parents {
    let rows = rows.iter().filter_map(|row| {
        let mut names = row.split(' ').map(str::to_string);
        Some((names.next()?, names.collect()))
    });
    rows.collect()
}

/// Git clears a commit away that no branch and no log names.
fn is_there(git: &Git, folder: &Path, commit: &str) -> Result<bool, NoAnswer> {
    let asked = ["cat-file", "-e", &format!("{commit}^{{commit}}")];
    Ok(git.ended(folder, &asked, None)?.0 == Some(0))
}

/// Those of `commits` that no other has in its history, in their order.
fn newest_of(git: &Git, folder: &Path, mut commits: Vec<String>) -> Result<Vec<String>, NoAnswer> {
    if commits.len() < 2 {
        return Ok(commits);
    }
    let mut asked = vec!["merge-base".to_string(), "--independent".to_string()];
    asked.extend(commits.iter().cloned());
    let newest = git.lines(folder, &asked)?;
    commits.retain(|commit| newest.contains(commit));
    Ok(commits)
}
