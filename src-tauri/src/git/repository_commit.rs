//! The commit of the files a person chose in the Git screen's Repository tab.
//!
//! It takes each file as it was shown or none, and says what else went in: a hook may edit or stage,
//! and another program may write meanwhile. Nothing here sends a commit.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::Path;
use std::time::{Duration, Instant};

use hardened_git::OperationInProgress;
use serde::{Deserialize, Serialize};

use super::repo::find_repo_root;
use super::repository_files::{Listing, NoTick, joined, judge, look_at, side_by_side};
use super::runner::{
    GitRun, StoppableRun, hardened_repository, replaces_a_filter, run_git, run_git_until_stopped,
    validate_vault_dir,
};
use crate::coded_error::coded;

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
        let vault_dir = validate_vault_dir(&vault_path)?;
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
        let vault_dir = validate_vault_dir(&vault_path)?;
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

/// What a commit under way leaves to the kind it is.
trait Commit {
    /// The one of `since` that this press made. `is_finished` is whether Git says that it did.
    fn among<'s>(&self, since: &'s [Since], is_finished: bool) -> Option<&'s str>;
    /// Takes back what was done to the index for it, and names what another Git kept there.
    fn undo(&self) -> Vec<String>;
    fn made(&self, commit: &str, is_stopped: bool) -> Result<GitCommitAnswer, String>;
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

    fn operation(&self) -> Result<Option<OperationInProgress>, String> {
        hardened_repository(self.repo_root)
            .operation_in_progress()
            .map_err(|error| coded("git-command-failed", error))
    }

    fn commit(
        &self,
        branch: Option<&str>,
        files: &[FileChosen],
    ) -> Result<GitCommitAnswer, String> {
        let repo_root = self.repo_root;
        if let Some(operation) = self.operation()?.map(OperationInProgress::name) {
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
        // Asked whatever Git answered: a commit stopped in `post-commit` is made.
        let is_finished = matches!(&ended, Ok(StoppableRun::Finished(run)) if run.success);
        let since = made::commits_since(self.repo_root, head);
        let made = since
            .as_deref()
            .map(|since| commit.among(since, is_finished));
        if let Ok(Some(made)) = made {
            // When that cannot be read it is an error that says the commit was made: nobody may
            // take it for one that holds only what was chosen.
            return commit
                .made(made, is_stopped)
                .map_err(|error| coded("commit-made-not-compared", error));
        }
        let still_staged = commit.undo();
        since?;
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
    /// Whether it holds what was expected, or at least says it.
    fn is(&self, commit: &str) -> bool {
        let repo_root = self.press.repo_root;
        let unlike = self.expected.unlike(repo_root, commit);
        let is_message = |subject| {
            run_git(repo_root, &["log", "-1", "--format=%B", commit])
                .is_ok_and(|message| message.stdout.contains(subject))
        };
        unlike.is_ok_and(|unlike| unlike.is_empty())
            || matches!(self.press.message, Message::Written { subject, .. } if is_message(subject))
    }
}

impl Commit for ChosenCommit<'_> {
    fn among<'s>(&self, since: &'s [Since], is_finished: bool) -> Option<&'s str> {
        let stands_on = |it: &&Since| it.parents.first().map(String::as_str) == self.head;
        let commit = since.first().filter(stands_on).or_else(|| since.last())?;
        (is_finished || self.is(&commit.hash)).then_some(&commit.hash)
    }

    fn undo(&self) -> Vec<String> {
        self.intended.undo(self.press.repo_root)
    }

    fn made(&self, commit: &str, is_stopped: bool) -> Result<GitCommitAnswer, String> {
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
    let started = Instant::now();
    loop {
        let answer = step();
        if !is_locked(&answer) || started.elapsed() >= LOCK_PATIENCE {
            return answer;
        }
        std::thread::sleep(LOCK_PAUSE);
    }
}

fn is_locked_out(run: &GitRun) -> bool {
    !run.success && run.stderr.lines().any(|line| locked_file(line).is_some())
}
