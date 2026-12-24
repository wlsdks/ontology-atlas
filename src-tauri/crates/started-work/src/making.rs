//! The branch and the folder of a task, and what is taken away again when Git makes none.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use confined_files::{is_same_folder, remove_empty_folder};
use hardened_git::{GitRunError, PersonsWorktree, add_persons_worktree};

use crate::answers::{Left, SetUp, SetUpEnd};
use crate::git::{Git, listed_folders};
use crate::last_lines::LastLines;
use crate::project::{Project, is_something_at};

/// The checkout and the repository's own set-up together.
pub(crate) const MOST_TIME: Duration = Duration::from_mins(2);

pub(crate) enum Made {
    /// Git lists the folder, spelled as it says it to everyone.
    Ready {
        folder: PathBuf,
        set_up: Option<SetUp>,
    },
    NotMade {
        said: Vec<String>,
        timed_out: bool,
        left: Left,
    },
}

/// Makes `branch` at the project's starting point and its folder. `should_stop` is asked while Git
/// and the hook run.
///
/// An app that dies in here, or whose quit does not wait long enough, leaves what is made by then.
/// Whoever keeps a line of a task has to write the repository, the branch, the folder and the
/// starting commit before this call: with them a later run can name it, and tell it from used work.
pub(crate) fn make(
    project: &Project,
    branch: &str,
    most_time: Duration,
    environment: Vec<(std::ffi::OsString, std::ffi::OsString)>,
    should_stop: &dyn Fn() -> bool,
) -> Made {
    let git = Git::at(&project.top, environment);
    let folder = project.folder_of(branch);
    let beside = folder.parent().unwrap_or(&project.top).to_path_buf();
    let beside_was_there = is_something_at(&beside);
    if let Err(said) = make_branch(&git, project, branch) {
        return Made::NotMade {
            said,
            timed_out: false,
            left: Left::default(),
        };
    }
    let heard = Arc::new(Mutex::new(LastLines::default()));
    let listener = Arc::clone(&heard);
    let ended = add_persons_worktree(PersonsWorktree {
        repository: &project.top,
        folder: &folder,
        branch,
        timeout: most_time,
        stop: should_stop,
        end_group: &|git| {
            #[cfg(unix)]
            machine_calls::signal::end_group(git, machine_calls::signal::GROUP_END_WAIT);
            #[cfg(not(unix))]
            let _ = git;
        },
        heard: Arc::new(move |bytes| {
            let mut lines = listener.lock().unwrap_or_else(PoisonError::into_inner);
            lines.hear(bytes);
        }),
        environment: git.environment(),
    });
    let said = heard.lock().unwrap_or_else(PoisonError::into_inner).lines();
    let timed_out = matches!(ended, Err(GitRunError::TimedOut));
    if let Some(folder) = finished_folder(&git, &folder) {
        let ended_well = ended.as_ref().is_ok_and(hardened_git::GitOutput::success);
        let set_up = (!ended_well).then_some(SetUp {
            ended: if timed_out {
                SetUpEnd::TimedOut
            } else {
                SetUpEnd::Failed
            },
            said,
        });
        return Made::Ready { folder, set_up };
    }
    let said = match ended {
        Err(error) if said.is_empty() => vec![error.to_string()],
        _ => said,
    };
    take_away(&git, project, branch, &folder);
    if !beside_was_there {
        let _ = remove_empty_folder(&beside);
    }
    Made::NotMade {
        said,
        timed_out,
        left: Left {
            folder: is_something_at(&folder).then_some(folder),
            branch: has_branch(&git, branch).then(|| branch.to_string()),
        },
    }
}

/// Git refuses the name when any branch has it by now, so the branch is this start's own from here
/// on. It follows no other, so a push goes nowhere unasked.
fn make_branch(git: &Git, project: &Project, branch: &str) -> Result<(), Vec<String>> {
    const MUST_NOT_EXIST: &str = "";
    let reason = format!("branch: Created from {}", project.from.name);
    let made = git.run(&[
        "update-ref",
        "-m",
        &reason,
        &format!("refs/heads/{branch}"),
        &project.from.commit,
        MUST_NOT_EXIST,
    ]);
    match made {
        Some(output) if output.success() => Ok(()),
        Some(output) => {
            let mut lines = LastLines::default();
            lines.hear(&output.stderr);
            Err(lines.lines())
        }
        None => Err(Vec::new()),
    }
}

/// Git lists the folder and has written its files. Its exit code says neither: a hook gives its own.
fn finished_folder(git: &Git, folder: &Path) -> Option<PathBuf> {
    let listed = listed_folders(git)?.into_iter();
    let mut finished = listed.filter(|one| !one.is_unfinished && is_same_folder(&one.path, folder));
    Some(finished.next()?.path)
}

/// What Git left behind itself: its folder where that is empty, and the branch where it still stands
/// at its first commit and no worktree has it. Nothing here removes a file.
fn take_away(git: &Git, project: &Project, branch: &str, folder: &Path) {
    let _ = remove_empty_folder(folder);
    let is_in_use = listed_folders(git).is_none_or(|listed| {
        listed
            .iter()
            .any(|one| one.branch.as_deref() == Some(branch))
    });
    if !is_in_use {
        let reference = format!("refs/heads/{branch}");
        git.run(&["update-ref", "-d", &reference, &project.from.commit]);
    }
}

fn has_branch(git: &Git, branch: &str) -> bool {
    let reference = format!("refs/heads/{branch}");
    let answer = git.run(&["show-ref", "--verify", "--quiet", &reference]);
    answer.is_none_or(|answer| answer.success())
}
