//! The abort itself. Until Git has done it, every way out puts the files, the index and the merge
//! back as they were.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;
use std::time::SystemTime;

use act_door::Turn;
use hardened_git::OperationInProgress;

use super::{Kept, Plan, undo::take_back};
use crate::classify::{first_nonempty_line, refused_by_git};
use crate::merge_stop::conflicts::is_withheld;
use crate::merge_stop::entries::{Entries, Index, LOCK_WAIT, tree, when_free};
use crate::merge_stop::settle::write_staged;
use crate::merge_stop::stopped::{Merged, Stopped, edited};
use crate::merge_stop::way_back::{IndexBefore, SetAside, clear_folders, not_kept};
use crate::merge_stop::words;
use crate::repo::unfinished;
use crate::runner::{GitRun, check_run, run_git_write};
use git_calls::index_lock::IndexLock;
use git_calls::written_over::refuse_noted_over;
use git_review::discard::clear;
use git_review::held_text::{Act, Left, Standing, Taking};
use shown_changes::withheld::GuardedChange;

pub(in super::super) const ABORT: [&str; 2] = ["merge", "--abort"];
/// Notes the times of the files that were only touched: the abort refuses over one, and no question
/// writes the index.
const REFRESH: [&str; 3] = ["update-index", "--unmerged", "--refresh"];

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
    turn: &Turn,
    repo_root: &Path,
    stopped: &Stopped,
    merged: &Merged,
    plan: &Plan,
    question: &str,
) -> Result<Aborted, String> {
    // Refuses a repository with a filter that Atlas does not start, before anything changes.
    check_run(repo_root, &ABORT)?;
    // The abort notes where the branch stood, as a merge does.
    refuse_noted_over(repo_root)?;
    let withheld = withheld(repo_root, &plan.kept)?;
    let committed = tree(repo_root, &stopped.head)?;
    let known = &stopped.index;
    let Some(index) = IndexBefore::read(turn, repo_root, &stopped.git_dir, known)? else {
        return Ok(Aborted::Changed);
    };
    let mut press = Press {
        turn,
        repo_root,
        stopped,
        merged,
        plan,
        question,
        committed: &committed,
        index,
        aside: SetAside::of(turn, Act::Abort),
        seen: BTreeMap::new(),
        in_place: BTreeSet::new(),
        brought: None,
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
    turn: &'a Turn,
    repo_root: &'a Path,
    stopped: &'a Stopped,
    merged: &'a Merged,
    plan: &'a Plan,
    question: &'a str,
    committed: &'a Entries,
    index: IndexBefore<'a>,
    aside: SetAside<'a>,
    /// What stood at the place of each planned file before the press.
    seen: BTreeMap<&'a str, Left>,
    /// The named ones that are not aside.
    in_place: BTreeSet<&'a str>,
    /// The other files of the merge, once Git has run.
    brought: Option<Brought>,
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
        self.refresh()?;
        // Git deletes a staged file that no commit has. From here on nobody stages one.
        let index = self.stopped.git_dir.join("index");
        let lock = IndexLock::with_copy(&index, LOCK_WAIT).map_err(|error| not_kept(&error))?;
        if !self.is_as_planned()? {
            return Ok(Ended::Changed);
        }
        self.brought = Some(Brought::look(self));
        let run = lock.change(self.turn, self.repo_root, &ABORT);
        // Asked of the repository: Git may end with an error, or not end, over what it does after the
        // abort.
        if unfinished(self.repo_root)? == Some(OperationInProgress::Merge) {
            let said = first_nonempty_line(&GitRun::from(run?).stderr);
            return Ok(Ended::Refused(said.unwrap_or_default()));
        }
        lock.becomes_index().map_err(|error| not_kept(&error))?;
        Ok(Ended::Aborted)
    }

    fn refresh(&self) -> Result<(), String> {
        when_free(|| {
            let run = run_git_write(self.turn, self.repo_root, &REFRESH)?;
            // Any edit is an error here too, which is for the abort to judge.
            match run.stderr.lines().find(|line| line.contains("index.lock")) {
                Some(line) => Err(refused_by_git(line)),
                None => Ok(()),
            }
        })
    }

    fn hold(&mut self, taking: &mut Taking, withheld: &BTreeSet<String>) -> bool {
        self.in_place = self.plan.named().collect();
        let unstaged = self.plan.unstaged.iter().map(|(path, _)| path.as_str());
        for path in self.plan.named().chain(unstaged) {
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
            turn,
            repo_root,
            stopped,
            plan,
            committed,
            index,
            aside,
            seen,
            brought,
            ..
        } = self;
        let mut paths: BTreeSet<String> = index.give_back(&stopped.index).into_iter().collect();
        let own: BTreeSet<String> = plan.named().map(str::to_string).collect();
        let own: BTreeSet<String> = own.into_iter().filter(|path| aside.has(path)).collect();
        let mut others: BTreeSet<String> = aside.give_back(repo_root).into_iter().collect();
        let Some(brought) = brought else {
            paths.extend(others);
            return paths.into_iter().collect();
        };
        let is_own = |path: &str| own.contains(path);
        match take_back(turn, repo_root, stopped, plan, committed, is_own) {
            Ok(found) => others.extend(found),
            Err(error) => {
                log::warn!("git: nobody can say what an abort left: {error}");
                others.extend(brought.touched(repo_root));
            }
        }
        for (path, before) in &seen {
            let mut now = Left::read(repo_root, path);
            // The person had taken it away, and Git wrote the last commit's there.
            if *before == Left::Nothing && now != Left::Nothing {
                clear(turn, repo_root, "HEAD", path);
                clear_folders(repo_root, path);
                now = Left::read(repo_root, path);
            }
            if now != *before {
                others.insert((*path).to_string());
            }
        }
        paths.extend(others);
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
            self.in_place.remove(path.as_str());
            if self.stopped.index.entries.contains_key(path) {
                taken.push(path.as_str());
            }
        }
        if taken.is_empty() {
            return Ok(true);
        }
        let written = write_staged(self.turn, self.repo_root, &taken);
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
                .in_place
                .iter()
                .all(|path| self.seen.get(path) == Some(&Left::read(self.repo_root, path))))
    }
}

/// The files Git takes back that the person never touched, by what tells that one was written.
struct Brought(BTreeMap<String, Option<(u64, SystemTime)>>);

impl Brought {
    fn look(press: &Press<'_>) -> Self {
        let entries = &press.stopped.index.entries;
        let names = press.committed.keys().chain(entries.keys());
        let names = names.filter(|path| {
            entries.get(*path) != press.committed.get(*path)
                && !press.seen.contains_key(path.as_str())
        });
        let stamps = names.map(|path| (path.clone(), stamp(press.repo_root, path)));
        Self(stamps.collect())
    }

    fn touched(self, repo_root: &Path) -> impl Iterator<Item = String> {
        let files = self.0.into_iter();
        files
            .filter(|(path, before)| stamp(repo_root, path) != *before)
            .map(|(path, _)| path)
    }
}

fn stamp(repo_root: &Path, path: &str) -> Option<(u64, SystemTime)> {
    let found = fs::symlink_metadata(repo_root.join(path)).ok()?;
    Some((found.len(), found.modified().ok()?))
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
