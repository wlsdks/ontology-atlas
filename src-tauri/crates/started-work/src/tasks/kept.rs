//! One line for each task on the disk, so that a person can go on after Atlas was closed. A line
//! holds what [`Line`] names and nothing else (`docs/specs/2026-12-24-start-work.md`, "Rules that must
//! change", 2). It goes when the person takes the task off the list, or when Git no longer lists its
//! folder.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock, PoisonError};

use confined_files::{Kept, StoredError, is_same_folder, read_stored, replace_stored};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{StartedWork, Task};
use crate::answers::{Left, Phase, SetUpEnd, TaskTerminal};
use crate::project::{Checkout, is_something_at};
use crate::terminals;

const FILE: &str = "started-work.json";
const FORMAT: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Line {
    repository: PathBuf,
    folder: PathBuf,
    branch: String,
    what: String,
    /// The name the person gave it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    tool: Tool,
    /// None until Git had made the folder: a line that still has none is of a start that was cut off.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    conversation: Option<Uuid>,
    started_at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Tool {
    ClaudeCode,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
struct Lines {
    format: u32,
    tasks: Vec<Line>,
}

/// Where the lines are, and what stands there.
#[derive(Default)]
pub(super) struct Record {
    file: OnceLock<PathBuf>,
    standing: Mutex<Standing>,
}

#[derive(Default)]
enum Standing {
    #[default]
    Unread,
    /// `is_refused`: the last save failed, which was told.
    Own {
        lines: Kept<Lines>,
        is_refused: bool,
    },
    /// Not this run's to write: a newer Atlas's, one the system would not read, or none at all.
    Closed,
}

impl StartedWork {
    /// From here on a line for each task is kept in `folder`, and the tasks of earlier runs come back
    /// from there. Without this call nothing outlives the app.
    pub fn keep_in(&self, folder: &Path) {
        let _ = self.record.file.set(folder.join(FILE));
    }

    /// Lists the tasks of earlier runs, once and before anything is written.
    pub(super) fn bring_back(&self) {
        let mut standing = self.standing();
        if !matches!(*standing, Standing::Unread) {
            return;
        }
        *standing = Standing::Closed;
        let Some(file) = self.record.file.get() else {
            return;
        };
        let none = || Lines {
            format: FORMAT,
            tasks: Vec::new(),
        };
        let read = read_stored(file, "format", FORMAT, |bytes| {
            serde_json::from_slice(bytes)
        });
        let lines = match read
            .map_err(StoredError::from)
            .and_then(|read| read.or_first(none))
        {
            Ok(lines) => lines,
            Err(why) => return (self.settings.is_not_kept)(&why.to_string()),
        };
        let mut checkouts: Vec<(&Path, Option<Checkout>)> = Vec::new();
        let mut back = Vec::new();
        for line in &lines.tasks {
            let known = checkouts
                .iter()
                .position(|(top, _)| *top == line.repository);
            let at = known.unwrap_or_else(|| {
                let checkout = Checkout::granted(&line.repository, &self.settings).ok();
                checkouts.push((&line.repository, checkout));
                checkouts.len() - 1
            });
            let checkout = checkouts
                .get(at)
                .and_then(|(_, checkout)| checkout.as_ref());
            back.extend(task_of(line, checkout));
        }
        self.held().tasks.splice(0..0, back);
        *standing = Standing::Own {
            lines,
            is_refused: false,
        };
    }

    /// Writes the lines where they are no longer what the disk holds. Every change of a task that a line
    /// tells of is followed by this; a save that fails is tried again by the next.
    pub(super) fn keep(&self) {
        let mut standing = self.standing();
        let (Standing::Own { lines, is_refused }, Some(file)) =
            (&mut *standing, self.record.file.get())
        else {
            return;
        };
        let Some(terminals) = terminals::all(&self.host) else {
            return;
        };
        let tasks: Vec<Line> = {
            let held = self.held();
            held.tasks
                .iter()
                .filter_map(|task| line_of(task, &terminals))
                .collect()
        };
        if lines.tasks == tasks {
            return;
        }
        let before = std::mem::replace(&mut lines.tasks, tasks);
        let saved = serde_json::to_vec_pretty(&**lines)
            .map_err(|error| StoredError::Io(error.into()))
            .and_then(|bytes| replace_stored(file, lines, &bytes));
        match saved {
            Ok(_) => *is_refused = false,
            Err(error) => {
                lines.tasks = before;
                if !*is_refused {
                    (self.settings.is_not_kept)(&error.to_string());
                }
                *is_refused = true;
            }
        }
    }

    fn standing(&self) -> std::sync::MutexGuard<'_, Standing> {
        self.record
            .standing
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

/// None of a start that failed and left nothing.
fn line_of(task: &Task, terminals: &[TaskTerminal]) -> Option<Line> {
    let conversation = match &task.phase {
        Phase::Ready => Some(task.live_conversation(terminals)),
        Phase::Making => None,
        Phase::Failed { left, .. } if left.is_nothing() => return None,
        Phase::Failed { .. } => None,
    };
    Some(Line {
        repository: task.repository.clone(),
        folder: task.folder.clone(),
        branch: task.branch.clone(),
        what: task.what.clone(),
        name: task.name.clone(),
        tool: Tool::ClaudeCode,
        conversation,
        started_at: task.started_at,
    })
}

/// The task a line tells of, or `None` where nothing is left of it. `checkout` is `None` for a
/// repository that cannot be asked now, such as one on a disk that is not attached: its task stays.
fn task_of(line: &Line, checkout: Option<&Checkout>) -> Option<Task> {
    let mut phase = Phase::Ready;
    let mut commit = None;
    if let Some(checkout) = checkout {
        let is_it = |path: &Path| path == line.folder || is_same_folder(path, &line.folder);
        let listed = checkout.folders.iter().find(|one| is_it(&one.path));
        let was_cut_off = line.conversation.is_none();
        match listed {
            Some(listed) if !(was_cut_off && listed.is_unfinished) => {}
            _ if was_cut_off => {
                let left = Left {
                    folder: is_something_at(&line.folder).then(|| line.folder.clone()),
                    branch: checkout
                        .git
                        .has_branch(&line.branch)
                        .then(|| line.branch.clone()),
                };
                if left.is_nothing() {
                    return None;
                }
                phase = Phase::Failed {
                    ended: SetUpEnd::Stopped,
                    said: Vec::new(),
                    left,
                };
            }
            _ => return None,
        }
        commit = checkout.git.first_commit_of(&line.branch);
    }
    let conversation = line.conversation.unwrap_or_else(Uuid::new_v4);
    Some(Task {
        id: conversation,
        session: conversation,
        spare: None,
        repository: line.repository.clone(),
        shared: line.repository.clone(),
        title: line.what.clone(),
        what: line.what.clone(),
        name: line.name.clone(),
        message: None,
        branch: line.branch.clone(),
        folder: line.folder.clone(),
        commit,
        started_at: line.started_at,
        phase,
        left_before: Vec::new(),
        set_up: None,
        terminals: Vec::new(),
        last_agent: None,
        may_have_sent: true,
        is_opening: false,
        is_ending: false,
    })
}
