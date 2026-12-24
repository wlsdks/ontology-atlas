//! The commit that finishes a stopped merge.

use std::collections::BTreeSet;
use std::path::Path;

use act_door::Turn;
use hardened_git::OperationInProgress;

use super::entries::{self, Entry, Index, held_by, put_in_the_index};
use super::expected::Expected;
use super::intended::in_the_way_of;
use super::made::{Since, tidy};
use super::refusal::Refusal;
use super::running::Running;
use super::{
    Commit, Ended, FileNamed, GitCommitAnswer, Message, Press, answer, ended_by_nul, is_locked_out,
    stopped, while_locked,
};
use crate::git::repo::{read_head, unfinished};
use crate::git::runner::{GitRun, run_git, run_git_write_with_input};

/// Finishes the merge that stopped in the repository at `repo_root`: everything staged there, and
/// `files` as they stand on disk. `message` is a subject and a description, and `None` the message
/// Git prepared. It runs the hooks, and `git_commit_stop` ends it.
///
/// The caller has judged that every conflict is settled and gives those files, whether or not they
/// are staged: one that was settled in an editor is not. `changed` looks at them again and names
/// those that are no longer as they were shown; it is asked once their content was read for the
/// comparison, so a write is found by it or in the commit.
///
/// Without a commit the merge stands as it stood, and what was in conflict in the index is again.
/// `alsoHeld` names what a hook or another program put in, or left otherwise than it was shown.
pub(in crate::git) fn commit_stopped_merge(
    turn: &Turn,
    running: &Running,
    message: Option<(&str, Option<&str>)>,
    files: &[&str],
    changed: impl FnOnce() -> Result<Vec<String>, String>,
) -> Result<GitCommitAnswer, String> {
    let message = match message {
        None => Message::Prepared,
        Some((subject, description)) => match Message::written(subject, description) {
            Some(message) => message,
            None => return Ok(GitCommitAnswer::NoSubject),
        },
    };
    let press = Press {
        turn,
        repo_root: running.repo_root(),
        message,
        running,
    };
    press.finish(files, changed)
}

impl Press<'_> {
    fn finish(
        &self,
        files: &[&str],
        changed: impl FnOnce() -> Result<Vec<String>, String>,
    ) -> Result<GitCommitAnswer, String> {
        let repo_root = self.repo_root;
        match unfinished(repo_root)? {
            Some(OperationInProgress::Merge) => {}
            // It was finished or aborted elsewhere, and this would commit something else.
            None => return Ok(GitCommitAnswer::Changed { paths: Vec::new() }),
            Some(other) => {
                let operation = other.name();
                return Ok(GitCommitAnswer::Operation { operation });
            }
        }
        let head = read_head(repo_root)?;
        let merged = run_git(repo_root, &["rev-parse", "--verify", "-q", "MERGE_HEAD"])?;
        let index = entries::index(repo_root)?;
        let expected = Expected::of_the_index(repo_root, files)?;
        let paths = changed()?;
        if !paths.is_empty() {
            return Ok(GitCommitAnswer::Changed { paths });
        }
        let merge = Merge {
            turn: self.turn,
            repo_root,
            message: &self.message,
            head: head.as_deref(),
            merged: merged.stdout.trim(),
            staged: Staged::of(files, &index, expected.entries(repo_root)?),
            expected,
        };
        if self.running.is_stopped() {
            return Ok(stopped(Vec::new()));
        }
        let ended = match merge.staged.stage(self.turn, repo_root) {
            Ok(run) if run.success => self.git_commit(&[], b""),
            Ok(run) => return Ok(answer(Refusal::of_add(&run), merge.undo())),
            Err(error) => Err(error),
        };
        self.conclude(merge.head, ended, &merge)
    }
}

struct Merge<'a> {
    turn: &'a Turn,
    repo_root: &'a Path,
    message: &'a Message<'a>,
    head: Option<&'a str>,
    /// The first commit that is merged in.
    merged: &'a str,
    staged: Staged<'a>,
    expected: Expected,
}

impl Merge<'_> {
    /// Of a merge whose first side is already in one that is merged in, Git makes the latter the
    /// first parent, so the commits of that branch are among those since the press too.
    fn is_merge(&self, commit: &Since) -> bool {
        commit.parents.iter().any(|parent| parent == self.merged)
    }

    /// Whether the merge was finished or given up elsewhere.
    fn is_over(&self) -> Result<bool, String> {
        let now = run_git(
            self.repo_root,
            &["rev-parse", "--verify", "-q", "MERGE_HEAD"],
        );
        Ok(now?.stdout.trim() != self.merged)
    }
}

impl Commit for Merge<'_> {
    /// Another program may have finished the merge just before, and then this press made a plain
    /// commit on it or none.
    fn among<'s>(&self, since: &'s [Since], ended: Ended) -> Option<&'s Since> {
        let merge = || since.iter().find(|commit| self.is_merge(commit));
        match (since, ended) {
            ([only], Ended::Made) => return Some(only),
            (_, Ended::Stopped) => return merge(),
            (_, Ended::Failed) => return None,
            (_, Ended::Made) => {}
        }
        let Message::Written { subject, .. } = *self.message else {
            // The prepared message is there for a merge alone.
            return merge();
        };
        let mut said = since.iter().filter(|commit| commit.says(subject));
        let is_as_expected = |commit: &&Since| {
            let unlike = self.expected.unlike(self.repo_root, &commit.hash);
            unlike.is_ok_and(|unlike| unlike.is_empty())
        };
        let exact = said.clone().find(is_as_expected);
        let of_a_merge = || said.clone().find(|commit| self.is_merge(commit));
        exact.or_else(of_a_merge).or_else(|| said.next())
    }

    fn overtaken(&self) -> Option<Vec<String>> {
        matches!(self.is_over(), Ok(true)).then(Vec::new)
    }

    fn undo(&self) -> Vec<String> {
        self.staged.undo(self.turn, self.repo_root, self.is_over())
    }

    fn made(&self, commit: &Since, is_stopped: bool) -> Result<GitCommitAnswer, String> {
        let unlike = self.expected.unlike(self.repo_root, &commit.hash)?;
        let named = |path| FileNamed {
            path,
            old_path: None,
        };
        let before = if self.is_merge(commit) {
            self.head
        } else {
            commit.parent()
        };
        Ok(GitCommitAnswer::Committed {
            hash: commit.hash.clone(),
            files: held_by(self.repo_root, before, &commit.hash)?.len(),
            also_held: unlike.into_iter().map(named).collect(),
            stopped: is_stopped,
            still_staged: Vec::new(),
        })
    }
}

/// The files that the index does not yet have as they stand on disk.
struct Staged<'a> {
    names: Vec<&'a str>,
    /// What the index held under those names, and where one of them cannot stand beside it.
    before: Vec<(&'a str, &'a [Entry])>,
    /// What it holds once they are staged.
    after: Index,
}

impl<'a> Staged<'a> {
    fn of(files: &[&'a str], index: &'a Index, after: Index) -> Self {
        let files: BTreeSet<&str> = files.iter().copied().collect();
        let differ = files
            .into_iter()
            .filter(|name| index.get(*name) != after.get(*name));
        let names: Vec<&str> = differ.collect();
        let before = names.iter().flat_map(|name| {
            let own = index.get_key_value(*name);
            own.map(|(name, entries)| (name.as_str(), entries.as_slice()))
                .into_iter()
                .chain(in_the_way_of(name, index))
        });
        Self {
            before: before.collect(),
            names,
            after,
        }
    }

    fn stage(&self, turn: &Turn, repo_root: &Path) -> Result<GitRun, String> {
        if self.names.is_empty() {
            return Ok(GitRun {
                success: true,
                stdout: String::new(),
                stderr: String::new(),
            });
        }
        let update = ["update-index", "-z", "--add", "--remove", "--replace"];
        let names = ended_by_nul(self.names.iter().copied());
        while_locked(
            || {
                let update = [&update[..], &["--stdin"]].concat();
                run_git_write_with_input(turn, repo_root, &update, &names).map(GitRun::from)
            },
            |run| run.as_ref().is_ok_and(is_locked_out),
        )
    }

    /// Puts back what the index held, and names what it still holds because another Git has it. A
    /// file that somebody staged otherwise since is theirs. Once the merge `is_over` its conflicts are
    /// too, and a file is as `HEAD` has it; where nobody can say whether it is, nothing is put back.
    fn undo(&self, turn: &Turn, repo_root: &Path, is_over: Result<bool, String>) -> Vec<String> {
        if self.names.is_empty() {
            return Vec::new();
        }
        let undone = entries::index(repo_root).and_then(|now| {
            if is_over? {
                let is_ours = |name: &str| {
                    self.names.contains(&name) && now.get(name) == self.after.get(name)
                };
                return tidy(turn, repo_root, None, is_ours);
            }
            let mut lines = Vec::new();
            for name in &self.names {
                if let Some(entries) = now.get(*name)
                    && Some(entries) == self.after.get(*name)
                {
                    let nothing = entries
                        .first()
                        .map(|entry| Entry::nothing(entry.id_length()));
                    lines.extend(nothing.iter().flat_map(|nothing| nothing.line(name)));
                }
            }
            for (name, entries) in &self.before {
                if now.get(*name) == self.after.get(*name) {
                    lines.extend(entries.iter().flat_map(|entry| entry.line(name)));
                }
            }
            if !lines.is_empty() {
                put_in_the_index(turn, repo_root, &lines)?;
            }
            Ok(Vec::new())
        });
        if let Ok(left) = undone {
            return left;
        }
        self.names.iter().map(|name| (*name).to_string()).collect()
    }
}
