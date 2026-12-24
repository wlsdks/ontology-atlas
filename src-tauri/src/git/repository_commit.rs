//! The commit of the files a person chose in the Git screen's Repository tab.
//!
//! It takes each file as it was shown or none, and says what else went in: a hook may edit or stage,
//! and another program may write meanwhile. Nothing here sends a commit.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::BTreeSet;
use std::path::Path;
use std::time::{Duration, Instant};

use hardened_git::OperationInProgress;
use serde::{Deserialize, Serialize};

use super::repo::{find_repo_root, unfinished};
use super::repository_files::{Listing, NoTick, joined, judge, look_at, side_by_side};
use super::runner::{GitRun, StoppableRun, replaces_a_filter, run_git, run_git_until_stopped};
use crate::coded_error::coded;
use crate::vault::GrantedVault;

mod chosen;
mod entries;
mod expected;
mod intended;
mod made;
pub(in crate::git) mod merge;
mod refusal;
mod running;
#[cfg(test)]
mod tests;

use chosen::Chosen;
use entries::Index;
use expected::Expected;
use intended::Intended;
use made::Since;
use refusal::{Refusal, RefusedBy, locked_file};
use running::Running;

/// How long a small step on the index is tried again while another Git holds it.
const LOCK_PATIENCE: Duration = Duration::from_secs(1);
const LOCK_PAUSE: Duration = Duration::from_millis(50);
/// The most bytes of names that go on a command line: Windows takes 32,767 characters in all.
const LONGEST_COMMAND_LINE: usize = 16 * 1024;

/// A ticked file, as its row said it.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChosen {
    path: String,
    old_path: Option<String>,
    /// Of its lines when they were shown, and of its row when not.
    stamp: String,
}

/// A file by its name, and the one it had before when this same change renamed it.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileNamed {
    path: String,
    old_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FileNotAllowed {
    path: String,
    why: NoTick,
}

/// Only `committed` made one. Every other answer left `HEAD` and the index as they were, but for
/// the names of `still_staged`, which another Git kept Atlas from taking out again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitCommitAnswer {
    Committed {
        hash: String,
        /// All it holds, chosen or not; a rename is one.
        files: usize,
        /// What went in without being chosen, and what was chosen and went in otherwise than it was
        /// shown.
        also_held: Vec<FileNamed>,
        /// The person pressed Stop, and it was made all the same.
        stopped: bool,
        still_staged: Vec<String>,
    },
    /// These are not what was shown any more.
    Changed {
        paths: Vec<String>,
    },
    NotAllowed {
        files: Vec<FileNotAllowed>,
    },
    Refused {
        by: RefusedBy,
        output: Vec<String>,
        still_staged: Vec<String>,
    },
    Stopped {
        still_staged: Vec<String>,
    },
    /// Another Git holds this file.
    Locked {
        file: String,
        still_staged: Vec<String>,
    },
    NoIdentity,
    NoSubject,
    /// `HEAD` is on another branch than the one shown, or on none.
    BranchMoved,
    /// Git was stopped in the middle of this.
    Operation {
        operation: &'static str,
    },
}

/// Commits `files` as they were shown on `branch`, or says why it did not. `None` outside a
/// repository. It lasts as long as the hooks do; [`git_commit_stop`] ends it.
#[tauri::command(async)]
pub fn git_commit_chosen(
    vault_path: String,
    subject: String,
    description: Option<String>,
    branch: Option<String>,
    files: Vec<FileChosen>,
) -> Result<Option<GitCommitAnswer>, String> {
    crate::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        let Some(message) = Message::written(&subject, description.as_deref()) else {
            return Ok(Some(GitCommitAnswer::NoSubject));
        };
        let Some(repo_root) = find_repo_root(&vault_dir)? else {
            return Ok(None);
        };
        let commit = |press: &Press<'_>| press.commit(branch.as_deref(), &files);
        Press::begin(&repo_root, message, commit).map(Some)
    })
}

/// Ends the commit that runs in the repository around the open folder, hooks included, and says
/// whether one ran. What it came to is the answer of [`git_commit_chosen`].
#[tauri::command(async)]
pub fn git_commit_stop(vault_path: String) -> Result<bool, String> {
    crate::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        let repo_root = find_repo_root(&vault_dir)?;
        Ok(repo_root.is_some_and(|repo_root| running::stop(&repo_root)))
    })
}

enum Message<'a> {
    Written {
        subject: &'a str,
        description: Option<&'a str>,
    },
    /// The one Git wrote down when the merge stopped.
    Prepared,
}

impl<'a> Message<'a> {
    /// `None` without a subject.
    fn written(subject: &'a str, description: Option<&'a str>) -> Option<Self> {
        let subject = Some(subject.trim()).filter(|text| !text.is_empty())?;
        let description = description.map(str::trim).filter(|text| !text.is_empty());
        Some(Self::Written {
            subject,
            description,
        })
    }

    fn args(&self) -> Vec<&'a str> {
        match *self {
            Self::Written {
                subject,
                description,
            } => ["-m", subject]
                .into_iter()
                .chain(description.into_iter().flat_map(|text| ["-m", text]))
                .collect(),
            // Its comments name the files that were in conflict, and an editor would drop them.
            Self::Prepared => vec!["--no-edit", "--cleanup=strip"],
        }
    }
}

struct Press<'a> {
    repo_root: &'a Path,
    message: Message<'a>,
    running: Running,
}

/// What the end of Git's run says of a commit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Ended {
    /// It was made.
    Made,
    /// Nothing: a commit stopped in `post-commit` is made.
    Stopped,
    /// None was made, unless something else ended Git.
    Failed,
}

impl Ended {
    fn of(run: &Result<StoppableRun, String>) -> Self {
        // Git's word for a commit that stands beside an index it could not write.
        let is_made =
            |run: &GitRun| run.success || run.stderr.contains("fatal: repository has been updated");
        match run {
            Ok(StoppableRun::Finished(run)) if is_made(run) => Self::Made,
            Ok(StoppableRun::Stopped) => Self::Stopped,
            Ok(StoppableRun::Finished(_)) | Err(_) => Self::Failed,
        }
    }
}

/// What a commit under way leaves to the kind it is.
trait Commit {
    /// The one of `since`, newest first, that this press made. Another program may commit to the
    /// branch before it and after it.
    fn among<'s>(&self, since: &'s [Since], ended: Ended) -> Option<&'s Since>;
    /// The names that are no more as they were shown, where another program left a commit that
    /// failed nothing to do.
    fn overtaken(&self) -> Option<Vec<String>>;
    /// Takes back what was done to the index for it, and names what another Git kept there.
    fn undo(&self) -> Vec<String>;
    fn made(&self, commit: &Since, is_stopped: bool) -> Result<GitCommitAnswer, String>;
}

impl<'a> Press<'a> {
    /// `press`, unless another commit of Atlas runs in the repository.
    fn begin(
        repo_root: &'a Path,
        message: Message<'a>,
        press: impl FnOnce(&Self) -> Result<GitCommitAnswer, String>,
    ) -> Result<GitCommitAnswer, String> {
        let Some(running) = Running::start(repo_root) else {
            return Ok(GitCommitAnswer::Locked {
                file: index_lock(repo_root)?,
                still_staged: Vec::new(),
            });
        };
        press(&Self {
            repo_root,
            message,
            running,
        })
    }

    fn commit(
        &self,
        branch: Option<&str>,
        files: &[FileChosen],
    ) -> Result<GitCommitAnswer, String> {
        let repo_root = self.repo_root;
        if let Some(operation) = unfinished(repo_root)?.map(OperationInProgress::name) {
            return Ok(GitCommitAnswer::Operation { operation });
        }
        let listing = Listing::read(repo_root)?;
        if listing.branch.is_none() || listing.branch.as_deref() != branch {
            return Ok(GitCommitAnswer::BranchMoved);
        }
        let (chosen, mut paths) = Chosen::among(&listing, files);
        let look = || side_by_side(&chosen.files, |file| look_at(repo_root, file, 0).stamp);
        // Git would take no file for every file.
        if chosen.files.is_empty() || !paths.is_empty() {
            paths.extend(chosen.unlike(&look()?));
            paths.sort_unstable();
            return Ok(GitCommitAnswer::Changed { paths });
        }
        let head = listing.head.as_deref();
        let (judged, index, expected) = std::thread::scope(|scope| {
            let judged = scope.spawn(|| judge(repo_root, &listing, &chosen.files, None));
            let index = scope.spawn(|| entries::index(repo_root));
            let expected = Expected::of(repo_root, head, &chosen.gone(), &chosen.on_disk());
            (joined(judged), joined(index), expected)
        });
        let refused = chosen.not_allowed(&judged??);
        if !refused.is_empty() {
            return Ok(GitCommitAnswer::NotAllowed { files: refused });
        }
        // After the ids were taken: a write before this look is refused here, and a later one is
        // found in the commit.
        let paths = chosen.unlike(&look()?);
        if !paths.is_empty() {
            return Ok(GitCommitAnswer::Changed { paths });
        }
        let index = index??;
        self.commit_chosen(&ChosenCommit {
            press: self,
            head,
            chosen: &chosen,
            index: &index,
            intended: Intended::of(&chosen.on_disk(), &index),
            expected: &expected?,
        })
    }

    /// `git commit --only`, which keeps everything else in the index staged as it is.
    fn commit_chosen(&self, commit: &ChosenCommit<'_>) -> Result<GitCommitAnswer, String> {
        if self.running.is_stopped() {
            return Ok(stopped(Vec::new()));
        }
        let ended = match commit.intended.add(self.repo_root) {
            Ok(run) if run.success => {
                let names = commit.chosen.given_to_git(self.repo_root);
                with_names(self.repo_root, vec!["--only"], &names)
                    .and_then(|(args, stdin)| self.git_commit(&args, &stdin))
            }
            Ok(run) => return Ok(answer(Refusal::of_add(&run), commit.undo())),
            Err(error) => Err(error),
        };
        self.conclude(commit.head, ended, commit)
    }

    fn git_commit(&self, how: &[&str], stdin: &[u8]) -> Result<StoppableRun, String> {
        // A name or an email that Git would make up from the computer's.
        let start = ["-c", "user.useConfigOnly=true", "commit", "--quiet"];
        let args = [&start[..], &self.message.args(), how].concat();
        run_git_until_stopped(self.repo_root, &args, stdin, &|| self.running.is_stopped())
    }

    /// The answer of a commit on `head` that Git `ended`.
    fn conclude(
        &self,
        head: Option<&str>,
        ended: Result<StoppableRun, String>,
        commit: &dyn Commit,
    ) -> Result<GitCommitAnswer, String> {
        let is_stopped = self.running.is_stopped();
        let how = Ended::of(&ended);
        // Asked whatever Git answered.
        let since = made::commits_since(self.repo_root, head);
        if let Ok(since) = &since {
            // When that cannot be read it is an error that says the commit was made: nobody may
            // take it for one that holds only what was chosen.
            let not_compared = |error| coded("commit-made-not-compared", error);
            if let Some(made) = commit.among(since, how) {
                return commit.made(made, is_stopped).map_err(not_compared);
            }
            if how == Ended::Made && !since.is_empty() {
                return Err(not_compared(String::new()));
            }
        }
        let has_failed_beside_another =
            how == Ended::Failed && !matches!(&since, Ok(it) if it.is_empty());
        let overtaken = has_failed_beside_another
            .then(|| commit.overtaken())
            .flatten();
        let still_staged = commit.undo();
        since?;
        if let Some(paths) = overtaken
            && still_staged.is_empty()
        {
            return Ok(GitCommitAnswer::Changed { paths });
        }
        match ended? {
            StoppableRun::Stopped => Ok(stopped(still_staged)),
            StoppableRun::Finished(run) if run.success => {
                Err(coded("git-command-failed", "git commit made no commit"))
            }
            StoppableRun::Finished(run) => {
                let is_signed = is_signed(self.repo_root)?;
                Ok(answer(Refusal::of_commit(&run, is_signed), still_staged))
            }
        }
    }
}

struct ChosenCommit<'a> {
    press: &'a Press<'a>,
    head: Option<&'a str>,
    chosen: &'a Chosen,
    index: &'a Index,
    intended: Intended<'a>,
    expected: &'a Expected,
}

impl ChosenCommit<'_> {
    /// Whether `commit` changes a chosen file, and whether it holds every one as expected.
    fn holds(&self, commit: &Since, names: &BTreeSet<&str>) -> Result<(bool, bool), String> {
        let repo_root = self.press.repo_root;
        let held = entries::held_by(repo_root, commit.parent(), &commit.hash)?;
        if !held.iter().any(|it| names.contains(it.path.as_str())) {
            return Ok((false, false));
        }
        let unlike = self.expected.unlike(repo_root, &commit.hash)?;
        let is_as_expected = !unlike.iter().any(|name| names.contains(name.as_str()));
        Ok((true, is_as_expected))
    }
}

impl Commit for ChosenCommit<'_> {
    /// Known by what it holds and what it says. A hook may change either, and both only where Git
    /// says that a commit was made and no other one stands beside it.
    fn among<'s>(&self, since: &'s [Since], ended: Ended) -> Option<&'s Since> {
        if let ([only], Ended::Made) = (since, ended) {
            return Some(only);
        }
        let Message::Written { subject, .. } = self.press.message else {
            return None;
        };
        let names = self.chosen.names();
        let (mut by_message, mut by_content) = (None, None);
        for commit in since {
            let (is_of_a_file, is_as_expected) =
                self.holds(commit, &names).unwrap_or((false, false));
            let is_said = match ended {
                Ended::Failed => commit.has_the_line(subject),
                Ended::Made | Ended::Stopped => commit.says(subject),
            };
            if is_as_expected && is_said {
                return Some(commit);
            }
            let is_said = match ended {
                Ended::Made => is_said,
                Ended::Stopped | Ended::Failed => commit.has_the_line(subject),
            };
            if is_of_a_file && is_said {
                by_message = by_message.or(Some(commit));
            }
            if is_as_expected {
                by_content = by_content.or(Some(commit));
            }
        }
        // Where Git failed only both signs count: whoever committed the same files made it fail.
        by_message.or(by_content).filter(|_| ended != Ended::Failed)
    }

    fn overtaken(&self) -> Option<Vec<String>> {
        let repo_root = self.press.repo_root;
        let unlike = self.expected.unlike(repo_root, "HEAD").ok()?;
        let mut names = self.chosen.names().into_iter();
        let is_all_there = names.all(|name| !unlike.contains(name));
        let files = self.chosen.files.iter();
        is_all_there.then(|| files.map(|file| file.path.clone()).collect())
    }

    fn undo(&self) -> Vec<String> {
        self.intended.undo(self.press.repo_root)
    }

    fn made(&self, commit: &Since, is_stopped: bool) -> Result<GitCommitAnswer, String> {
        made::answer(
            self.press.repo_root,
            self.head,
            commit,
            self.chosen,
            self.index,
            self.expected,
            is_stopped,
        )
    }
}

fn stopped(still_staged: Vec<String>) -> GitCommitAnswer {
    GitCommitAnswer::Stopped { still_staged }
}

fn answer(refusal: Refusal, still_staged: Vec<String>) -> GitCommitAnswer {
    match refusal {
        Refusal::Locked(file) => GitCommitAnswer::Locked { file, still_staged },
        Refusal::NoIdentity if still_staged.is_empty() => GitCommitAnswer::NoIdentity,
        Refusal::NoIdentity => GitCommitAnswer::Refused {
            by: RefusedBy::Git,
            output: Vec::new(),
            still_staged,
        },
        Refusal::By(by, output) => GitCommitAnswer::Refused {
            by,
            output,
            still_staged,
        },
    }
}

fn is_signed(repo_root: &Path) -> Result<bool, String> {
    let ask = ["config", "--type=bool", "--get", "commit.gpgSign"];
    Ok(run_git(repo_root, &ask)?.stdout.trim() == "true")
}

/// The lock that a Git which writes the index holds. A linked worktree has its own.
fn index_lock(repo_root: &Path) -> Result<String, String> {
    let git_dir = run_git(repo_root, &["rev-parse", "--absolute-git-dir"])?;
    let lock = Path::new(git_dir.stdout.trim_end_matches(['\r', '\n'])).join("index.lock");
    Ok(lock.to_string_lossy().into_owned())
}

/// `args` with `names` on standard input, whose bytes nothing changes on the way and whose number
/// nothing bounds. Where the repository names a filter that Atlas replaces they go on the command
/// line as long as they fit: only there does the guard read which files a run stores, and it would
/// else refuse this commit for any other changed file of that filter.
fn with_names<'a>(
    repo_root: &Path,
    mut args: Vec<&'a str>,
    names: &[&'a str],
) -> Result<(Vec<&'a str>, Vec<u8>), String> {
    let length: usize = names.iter().map(|name| name.len() + 3).sum();
    if length <= LONGEST_COMMAND_LINE && replaces_a_filter(repo_root)? {
        args.push("--");
        args.extend(names);
        return Ok((args, Vec::new()));
    }
    args.extend(["--pathspec-from-file=-", "--pathspec-file-nul"]);
    Ok((args, ended_by_nul(names.iter().copied())))
}

/// `names` as Git reads them from its input.
fn ended_by_nul<'a>(names: impl Iterator<Item = &'a str>) -> Vec<u8> {
    names
        .flat_map(|name| name.bytes().chain(std::iter::once(0)))
        .collect()
}

/// `step`, again for [`LOCK_PATIENCE`] while its answer names a lock.
fn while_locked<T>(
    step: impl Fn() -> Result<T, String>,
    is_locked: impl Fn(&Result<T, String>) -> bool,
) -> Result<T, String> {
    again_for(LOCK_PATIENCE, step, is_locked)
}

/// Tries once more after `patience` too: on a busy computer the first try alone can take that long.
fn again_for<T>(
    patience: Duration,
    step: impl Fn() -> Result<T, String>,
    is_locked: impl Fn(&Result<T, String>) -> bool,
) -> Result<T, String> {
    let started = Instant::now();
    let mut answer = step();
    let mut is_last = false;
    while is_locked(&answer) && !is_last {
        is_last = started.elapsed() >= patience;
        std::thread::sleep(LOCK_PAUSE);
        answer = step();
    }
    answer
}

fn is_locked_out(run: &GitRun) -> bool {
    !run.success && run.stderr.lines().any(|line| locked_file(line).is_some())
}
