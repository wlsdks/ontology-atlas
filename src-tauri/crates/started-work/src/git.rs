use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Duration;

use act_door::Turn;
use hardened_git::{GitInvocation, GitOutput, Purpose, run_git};

/// The branch work is measured from, and the full name of the reference it is read at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BaseLine {
    pub branch: String,
    pub reference: String,
}

/// Finds the base branch by the Git reads it is given: each answers what Git printed when it exited 0.
pub type FindBase = fn(&dyn Fn(&[&str]) -> Option<String>) -> Option<BaseLine>;

/// How the history of a branch that a start made begins.
pub(crate) const CREATED: &str = "branch: Created from ";

/// Hardened runs in one folder.
pub(crate) struct Git {
    folder: PathBuf,
    environment: Vec<(OsString, OsString)>,
}

impl Git {
    pub(crate) fn at(folder: &Path, environment: Vec<(OsString, OsString)>) -> Self {
        Self {
            folder: folder.to_path_buf(),
            environment,
        }
    }

    pub(crate) fn environment(&self) -> Vec<(OsString, OsString)> {
        self.environment.clone()
    }

    /// `None` when Git gave no answer at all.
    pub(crate) fn run(&self, args: &[&str]) -> Option<GitOutput> {
        self.run_within(args, None)
    }

    /// [`Self::run`] for a command that changes the repository.
    pub(crate) fn change(&self, turn: &Turn, args: &[&str]) -> Option<GitOutput> {
        self.start(Purpose::change(turn), args, None)
    }

    pub(crate) fn run_within(&self, args: &[&str], limit: Option<Duration>) -> Option<GitOutput> {
        self.start(Purpose::Ask, args, limit)
    }

    fn start(&self, purpose: Purpose, args: &[&str], limit: Option<Duration>) -> Option<GitOutput> {
        const MOST_OUTPUT: usize = 64 * 1024 * 1024;
        let args: Vec<String> = args.iter().map(ToString::to_string).collect();
        let mut invocation = GitInvocation::new(&self.folder, &args);
        invocation.purpose = purpose;
        invocation.max_output = MOST_OUTPUT;
        invocation.environment = Some(self.environment());
        if let Some(limit) = limit {
            invocation.timeout = limit;
        }
        run_git(invocation).ok()
    }

    /// What Git printed when it exited 0.
    pub(crate) fn text(&self, args: &[&str]) -> Option<String> {
        let output = self.run(args)?;
        output
            .success()
            .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
    }

    /// One line of it.
    pub(crate) fn line(&self, args: &[&str]) -> Option<String> {
        let line = self.text(args)?.trim_end_matches(['\n', '\r']).to_string();
        (!line.is_empty()).then_some(line)
    }

    /// Any answer but a plain "no such branch" leaves it open, and what may be there is named.
    pub(crate) fn has_branch(&self, branch: &str) -> bool {
        const ABSENT: i32 = 1;
        let reference = format!("refs/heads/{branch}");
        let answer = self.run(&["show-ref", "--verify", "--quiet", &reference]);
        answer.is_none_or(|answer| answer.code != Some(ABSENT))
    }

    /// The commit a start of Atlas made the branch at, as long as Git keeps the branch's history.
    pub(crate) fn first_commit_of(&self, branch: &str) -> Option<String> {
        let history = [
            "log",
            "-g",
            "--format=%H %gs",
            &format!("refs/heads/{branch}"),
            "--",
        ];
        let history = self.text(&history)?;
        let (commit, why) = history.lines().next_back()?.split_once(' ')?;
        why.starts_with(CREATED).then(|| commit.to_string())
    }
}

/// One folder of `git worktree list`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct ListedFolder {
    pub(crate) path: PathBuf,
    pub(crate) branch: Option<String>,
    pub(crate) is_bare: bool,
    pub(crate) lock: Lock,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum Lock {
    #[default]
    Open,
    /// Git's own until the files are there, so a killed Git leaves it.
    Unfinished,
    /// Someone's, by `git worktree lock`.
    Held,
}

/// `None` when Git did not answer.
pub(crate) fn listed_folders(git: &Git) -> Option<Vec<ListedFolder>> {
    let listing = git.text(&["worktree", "list", "--porcelain", "-z"])?;
    Some(folders_of(&listing))
}

fn folders_of(listing: &str) -> Vec<ListedFolder> {
    let mut folders: Vec<ListedFolder> = Vec::new();
    for field in listing.split('\0') {
        let (key, value) = field.split_once(' ').unwrap_or((field, ""));
        if key == "worktree" {
            folders.push(ListedFolder {
                path: value.into(),
                ..ListedFolder::default()
            });
        }
        let Some(folder) = folders.last_mut() else {
            continue;
        };
        match key {
            "branch" => folder.branch = value.strip_prefix("refs/heads/").map(str::to_string),
            "bare" => folder.is_bare = true,
            "locked" if value == "initializing" => folder.lock = Lock::Unfinished,
            "locked" => folder.lock = Lock::Held,
            _ => {}
        }
    }
    folders
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_git_never_finished_is_told_from_one_a_person_locked() {
        let listing = "worktree /a\0HEAD 1\0branch refs/heads/main\0\0\
                       worktree /b\nc\0HEAD 1\0detached\0locked mine\0\0\
                       worktree /d\0HEAD 1\0branch refs/heads/x/y\0locked initializing\0\0";
        let folders = folders_of(listing);
        let told: Vec<_> = folders
            .iter()
            .map(|one| (one.branch.as_deref(), one.lock))
            .collect();
        assert_eq!(
            told,
            [
                (Some("main"), Lock::Open),
                (None, Lock::Held),
                (Some("x/y"), Lock::Unfinished)
            ]
        );
        assert_eq!(folders[1].path, Path::new("/b\nc"));
    }
}
