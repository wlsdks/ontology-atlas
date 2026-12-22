//! The abort itself. Until Git has done it, every way out puts the files, the index and the merge
//! back as they were.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use hardened_git::OperationInProgress;

use super::{Kept, Plan, undo::take_back};
use crate::coded_error::coded;
use crate::git::classify::first_nonempty_line;
use crate::git::document::withheld::GuardedChange;
use crate::git::held_text::{Act, Left, Standing, Taking};
use crate::git::merge_stop::conflicts::is_withheld;
use crate::git::merge_stop::entries::{Entries, Index, tree};
use crate::git::merge_stop::settle::write_staged;
use crate::git::merge_stop::stopped::{Merged, Stopped, edited};
use crate::git::merge_stop::way_back::{IndexBefore, SetAside};
use crate::git::merge_stop::words;
use crate::git::runner::{git_command, hardened_repository, run_git};

pub(in super::super) const ABORT: [&str; 2] = ["merge", "--abort"];

#[derive(Debug, PartialEq, Eq)]
pub(in super::super) enum Aborted {
    Done {
        put_back: Option<u32>,
    },
    /// Something is not what the question was about.
    Changed,
    /// Why Git did not.
    Refused(String),
    /// It did not happen, and these are not as they were.
    NotBack {
        paths: Vec<String>,
        reason: String,
    },
}

pub(in super::super) fn abort(
    repo_root: &Path,
    stopped: &Stopped,
    merged: &Merged,
    plan: &Plan,
    question: &str,
) -> Result<Aborted, String> {
    // Refuses a repository with a filter that Atlas does not start, before anything changes.
    git_command(repo_root, &ABORT)?;
    let withheld = withheld(repo_root, &plan.kept)?;
    let known = &stopped.index;
    let Some(index) = IndexBefore::read(repo_root, &stopped.git_dir, known)? else {
        return Ok(Aborted::Changed);
    };
    let mut press = Press {
        repo_root,
        stopped,
        merged,
        plan,
        question,
        index,
        aside: SetAside::of(Act::Abort),
        seen: BTreeMap::new(),
        has_git_run: false,
    };
    let mut taking = Taking::begin(Act::Abort, repo_root);
    let ended = press.run(&mut taking, &withheld);
    if ended != Ok(Ended::Aborted) {
        let paths = press.undo();
        return if paths.is_empty() {
            ended.map(|ended| match ended {
                Ended::Refused(reason) => Aborted::Refused(reason),
                Ended::Aborted | Ended::Changed => Aborted::Changed,
            })
        } else {
            let reason = match ended {
                Ok(Ended::Refused(reason)) => reason,
                Ok(_) => String::new(),
                Err(error) => words(&error),
            };
            Ok(Aborted::NotBack { paths, reason })
        };
    }
    let after = After::read(repo_root, &stopped.head, &plan.kept);
    let put_back = taking.finish(|path| {
        let after = after.as_ref();
        after.map_or(Left::Unknown, |after| after.left(repo_root, path))
    });
    press.aside.throw_away();
    Ok(Aborted::Done { put_back })
}

#[derive(Debug, PartialEq, Eq)]
enum Ended {
    Aborted,
    Changed,
    Refused(String),
}

struct Press<'a> {
    repo_root: &'a Path,
    stopped: &'a Stopped,
    merged: &'a Merged,
    plan: &'a Plan,
    question: &'a str,
    index: IndexBefore<'a>,
    aside: SetAside,
    /// What stands at each named place until Git takes it.
    seen: BTreeMap<&'a str, Left>,
    has_git_run: bool,
}

impl Press<'_> {
    fn run(&mut self, taking: &mut Taking, withheld: &BTreeSet<String>) -> Result<Ended, String> {
        if !self.hold(taking, withheld) || !self.set_aside()? {
            return Ok(Ended::Changed);
        }
        let unstaged = self.plan.unstaged.iter();
        let unstaged: Vec<_> = unstaged
            .map(|(path, entry)| (path.as_str(), entry.as_ref()))
            .collect();
        if !unstaged.is_empty() {
            self.index.change(&unstaged)?;
        }
        if !self.is_as_planned()? {
            return Ok(Ended::Changed);
        }
        self.has_git_run = true;
        let run = run_git(self.repo_root, &ABORT)?;
        let operation = hardened_repository(self.repo_root)
            .operation_in_progress()
            .map_err(|error| coded("git-command-failed", error))?;
        // Asked of the repository: Git may end with an error over what it does after the abort.
        if operation == Some(OperationInProgress::Merge) {
            let said = first_nonempty_line(&run.stderr);
            return Ok(Ended::Refused(said.unwrap_or_default()));
        }
        Ok(Ended::Aborted)
    }

    fn hold(&mut self, taking: &mut Taking, withheld: &BTreeSet<String>) -> bool {
        for path in self.plan.named() {
            self.seen.insert(path, Left::read(self.repo_root, path));
        }
        for Kept { path, .. } in &self.plan.kept {
            let is_held = Standing::read(self.repo_root, path)
                .is_some_and(|text| taking.hold(path, text, withheld.contains(path)));
            if !is_held {
                return false;
            }
        }
        // What is seen from now on is what the question was about. One that waits was never handed
        // out, so nothing equals it.
        let asked = self
            .plan
            .question(self.repo_root, self.stopped, self.merged);
        asked == self.question
    }

    /// Everything as it was before the press, and the names of what is not.
    fn undo(self) -> Vec<String> {
        let Self {
            repo_root,
            stopped,
            plan,
            index,
            aside,
            has_git_run,
            ..
        } = self;
        let mut paths: BTreeSet<String> = index.give_back(&stopped.index).into_iter().collect();
        let own: BTreeSet<String> = plan.named().map(str::to_string).collect();
        let own: BTreeSet<String> = own.into_iter().filter(|path| aside.has(path)).collect();
        paths.extend(aside.give_back(repo_root));
        if has_git_run {
            let taken_back = take_back(repo_root, stopped, plan, |path| own.contains(path));
            match taken_back {
                Ok(others) => paths.extend(others),
                Err(error) => {
                    log::warn!("git: nobody can say what an abort left: {error}");
                    paths.extend(plan.named().map(str::to_string));
                }
            }
        }
        paths.into_iter().collect()
    }

    /// Puts each edit that Git would refuse to abort over aside, and the staged text in its place.
    /// The files in conflict go too: Git takes those without asking, and it can end half way.
    fn set_aside(&mut self) -> Result<bool, String> {
        let kept = self.plan.kept.iter().filter(|kept| kept.is_unstaged);
        let kept = kept.map(|kept| &kept.path);
        let mut taken = Vec::new();
        let open = self.plan.open.iter();
        for path in self.plan.edited_again.iter().chain(kept).chain(open) {
            let Some(seen) = self.seen.get(path.as_str()) else {
                continue;
            };
            // Git aborts over a file that is only gone, and writes no file in the place of a folder
            // that is another repository's.
            let is_a_folder = || self.repo_root.join(path).is_dir();
            if *seen == Left::Nothing || *seen == Left::Unknown && is_a_folder() {
                continue;
            }
            if !self.aside.take(self.repo_root, path, seen)? {
                return Ok(false);
            }
            self.seen.remove(path.as_str());
            if self.stopped.index.entries.contains_key(path) {
                taken.push(path.as_str());
            }
        }
        if taken.is_empty() {
            return Ok(true);
        }
        let written = write_staged(self.repo_root, &taken);
        self.aside.note(self.repo_root, &taken);
        written.map(|()| true)
    }

    /// Looks once more, right before Git runs: an agent or a terminal may have written, or staged a
    /// file, since the question was compared.
    fn is_as_planned(&self) -> Result<bool, String> {
        let Some(now) = Stopped::read(self.repo_root)? else {
            return Ok(false);
        };
        if (&now.head, &now.heads) != (&self.stopped.head, &self.stopped.heads) {
            return Ok(false);
        }
        let plan = Plan::read(self.repo_root, &now, self.merged)?;
        let is_nothing_new = self.aside.are_as_written(self.repo_root)
            && plan.unstaged.is_empty()
            && plan.waits.is_empty();
        let mut named = plan.named();
        let is_staged_as_before =
            |path: &str| now.index.entries.get(path) == self.stopped.index.entries.get(path);
        Ok(is_nothing_new
            && named.all(|path| self.plan.named().any(|planned| planned == path))
            && self.plan.named().all(is_staged_as_before)
            && self
                .seen
                .iter()
                .all(|(path, seen)| *seen == Left::read(self.repo_root, path)))
    }
}

/// The kept files whose text nobody is shown.
fn withheld(repo_root: &Path, kept: &[Kept]) -> Result<BTreeSet<String>, String> {
    if kept.is_empty() {
        return Ok(BTreeSet::new());
    }
    let guard = GuardedChange::uncommitted(repo_root, repo_root, ".")?;
    let names = kept.iter().map(|kept| kept.path.clone());
    Ok(names.filter(|path| is_withheld(&guard, path)).collect())
}

/// What the abort left at `path`. Anything that is not the last commit's is somebody's: work that Git
/// itself had set aside when the merge began comes back with the abort.
struct After {
    committed: Entries,
    staged: Entries,
    edited: BTreeSet<String>,
    /// Read before all of that, so that a write since is told.
    lefts: BTreeMap<String, Left>,
}

impl After {
    fn read(repo_root: &Path, head: &str, kept: &[Kept]) -> Result<Self, String> {
        let lefts = kept
            .iter()
            .map(|kept| (kept.path.clone(), Left::read(repo_root, &kept.path)));
        Ok(Self {
            lefts: lefts.collect(),
            committed: tree(repo_root, head)?,
            staged: Index::read(repo_root)?.entries,
            edited: edited(repo_root)?,
        })
    }

    fn left(&self, repo_root: &Path, path: &str) -> Left {
        let left = Left::read(repo_root, path);
        let committed = self.committed.get(path);
        let is_as_committed = match committed {
            Some(_) => self.staged.get(path) == committed && !self.edited.contains(path),
            None => left == Left::Nothing,
        };
        if is_as_committed && self.lefts.get(path) == Some(&left) {
            left
        } else {
            Left::Unknown
        }
    }
}
