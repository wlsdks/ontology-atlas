//! The branch and the folder of a task, and what is taken away again when Git makes none.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use act_door::{Claim, Turn};
use confined_files::{is_same_folder, remove_empty_folder};
use hardened_git::{GitOutput, GitRunError, PersonsWorktree, add_persons_worktree};

use crate::answers::{Left, SetUp, SetUpEnd};
use crate::git::{CREATED, Git, listed_folders};
use crate::last_lines::LastLines;
use crate::project::{Project, is_something_at};
use crate::tasks::Settings;

/// For the programs of a stopped set-up to be gone: the folder they hold open is taken back next.
#[cfg(windows)]
const ENDED_WITHIN: Duration = Duration::from_secs(5);

/// The checkout and the repository's own set-up together.
pub(crate) const MOST_TIME: Duration = Duration::from_mins(2);

/// What a start of `branch` changes: the repository, and the folder it goes on with alone.
pub(crate) fn claims(project: &Project, branch: &str) -> [Claim; 2] {
    let folder = Claim::file(&project.folder_of(branch));
    [Claim::repository(&project.top), folder]
}

pub(crate) enum Made {
    /// Git lists the folder, spelled as it says it to everyone.
    Ready {
        folder: PathBuf,
        set_up: Option<SetUp>,
    },
    NotMade {
        ended: SetUpEnd,
        said: Vec<String>,
        left: Left,
    },
}

impl Made {
    pub(crate) fn nothing(ended: SetUpEnd, said: Vec<String>) -> Self {
        Self::NotMade {
            ended,
            said,
            left: Left::default(),
        }
    }
}

/// Makes `branch` at the project's starting point and its folder. `should_stop` is asked while Git
/// and the hook run.
///
/// An app that dies in here, or whose quit does not wait long enough, leaves what is made by then. The
/// work's line is written before this call, so a later run can name it.
///
/// `turn` holds [`claims`]. The repository is held for the branch alone: the checkout and the hook take
/// minutes, and from there on nothing is changed but what this start made, its folder and its branch.
pub(crate) fn make(
    turn: Turn,
    project: &Project,
    branch: &str,
    most_time: Duration,
    settings: &Settings,
    should_stop: &dyn Fn() -> bool,
) -> Made {
    let git = Git::at(&project.top, (settings.environment)());
    let folder = project.folder_of(branch);
    let beside = folder.parent().unwrap_or(&project.top).to_path_buf();
    let beside_was_there = is_something_at(&beside);
    let made = make_branch(&turn, &git, project, branch);
    if !made.as_ref().is_some_and(GitOutput::success) {
        // Without an answer the branch may be there, and may be this start's.
        let is_unsure = made.is_none() && has_branch(&git, branch);
        let mut said = LastLines::default();
        said.hear(&made.map_or_else(Vec::new, |made| made.stderr));
        return Made::NotMade {
            ended: SetUpEnd::Failed,
            said: said.lines(),
            left: Left {
                folder: None,
                branch: is_unsure.then(|| branch.to_string()),
            },
        };
    }
    let heard = Arc::new(Mutex::new(LastLines::default()));
    let listener = Arc::clone(&heard);
    let turn = turn.keeping_only(&Claim::file(&folder));
    // It waited for its turn since the place was looked at.
    if !project.place_stands(settings) {
        take_back(&turn, &git, project, branch);
        let place = folder.parent().unwrap_or(&folder);
        return Made::NotMade {
            ended: SetUpEnd::Failed,
            said: vec![format!("{} takes no new folder now", place.display())],
            left: Left {
                folder: None,
                branch: has_branch(&git, branch).then(|| branch.to_string()),
            },
        };
    }
    #[cfg(windows)]
    let job = std::cell::Cell::new(None);
    let ended = add_persons_worktree(
        &turn,
        PersonsWorktree {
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
            #[cfg(unix)]
            on_spawn: None,
            #[cfg(windows)]
            on_spawn: Some(hardened_git::ResumeSuspended(&|git| {
                job.set(Some(machine_calls::job::TreeJob::hold(git)?));
                Ok(())
            })),
            heard: Arc::new(move |bytes| {
                let mut lines = listener.lock().unwrap_or_else(PoisonError::into_inner);
                lines.hear(bytes);
            }),
            environment: git.environment(),
        },
    );
    #[cfg(windows)]
    if let Some(job) = job.take() {
        // What a set-up that came to its end left running goes on, as on the other systems.
        let _ = match ended {
            Err(GitRunError::TimedOut | GitRunError::Stopped) => job.end_within(ENDED_WITHIN),
            _ => job.release(),
        };
    }
    let said = heard.lock().unwrap_or_else(PoisonError::into_inner).lines();
    let how = match ended {
        Err(GitRunError::TimedOut) => SetUpEnd::TimedOut,
        Err(GitRunError::Stopped) => SetUpEnd::Stopped,
        _ => SetUpEnd::Failed,
    };
    if let Some(folder) = finished_folder(&git, &folder) {
        let ended_well = ended.as_ref().is_ok_and(GitOutput::success);
        let set_up = (!ended_well).then_some(SetUp { ended: how, said });
        return Made::Ready { folder, set_up };
    }
    let said = match ended {
        // A stop and a limit have words of their own on the screen.
        Err(error) if said.is_empty() && how == SetUpEnd::Failed => vec![error.to_string()],
        _ => said,
    };
    take_away(&turn, &git, project, branch, &folder);
    if !beside_was_there {
        let _ = remove_empty_folder(&beside);
    }
    Made::NotMade {
        ended: how,
        said,
        left: Left {
            folder: is_something_at(&folder).then_some(folder),
            branch: has_branch(&git, branch).then(|| branch.to_string()),
        },
    }
}

/// Git refuses the name when any branch has it by now, so the branch is this start's own from here
/// on. It follows no other, so a push goes nowhere unasked.
fn make_branch(turn: &Turn, git: &Git, project: &Project, branch: &str) -> Option<GitOutput> {
    const MUST_NOT_EXIST: &str = "";
    let reason = format!("{CREATED}{}", project.from.name);
    git.change(
        turn,
        &[
            "update-ref",
            "-m",
            &reason,
            &format!("refs/heads/{branch}"),
            &project.from.commit,
            MUST_NOT_EXIST,
        ],
    )
}

/// Git lists the folder and has written its files. Its exit code says neither: a hook gives its own.
fn finished_folder(git: &Git, folder: &Path) -> Option<PathBuf> {
    let listed = listed_folders(git)?.into_iter();
    let mut finished = listed.filter(|one| !one.is_unfinished && is_same_folder(&one.path, folder));
    Some(finished.next()?.path)
}

/// What Git left behind itself: its folder where that is empty, and the branch where it still stands
/// at its first commit and no worktree has it. Nothing here removes a file.
fn take_away(turn: &Turn, git: &Git, project: &Project, branch: &str, folder: &Path) {
    let _ = remove_empty_folder(folder);
    take_back(turn, git, project, branch);
}

/// The branch alone, where nothing holds it.
fn take_back(turn: &Turn, git: &Git, project: &Project, branch: &str) {
    let is_in_use = listed_folders(git).is_none_or(|listed| {
        listed
            .iter()
            .any(|one| one.branch.as_deref() == Some(branch))
    });
    if !is_in_use {
        let reference = format!("refs/heads/{branch}");
        git.change(
            turn,
            &["update-ref", "-d", &reference, &project.from.commit],
        );
    }
}

/// Any answer but a plain "no such branch" leaves it open, and what may be there is named.
fn has_branch(git: &Git, branch: &str) -> bool {
    const ABSENT: i32 = 1;
    let reference = format!("refs/heads/{branch}");
    let answer = git.run(&["show-ref", "--verify", "--quiet", &reference]);
    answer.is_none_or(|answer| answer.code != Some(ABSENT))
}
