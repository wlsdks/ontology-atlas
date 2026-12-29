use atlas_contract::{Cue, Gives, Operation, Text, wire};

use crate::compositions::task_folders::failure::TaskFolderFailure;
use crate::compositions::task_folders::reads::{Reads, task_of};

pub(crate) struct TaskFolderShow;

#[wire(input)]
pub(crate) struct TaskFolderShowInput {
    /// The folder is found by it, and no path is taken from the page.
    task: Text<36>,
}

impl Operation for TaskFolderShow {
    const NAME: &'static str = "task_folder_show";
    const SUMMARY: &'static str = "Shows the folder of one task in Finder or the file manager.";
}

impl Cue for TaskFolderShow {
    const NEVER_WAITS: &'static str = "it starts a thread and waits for nothing of it";
    type Input = TaskFolderShowInput;
    type Failure = TaskFolderFailure;
}

impl Gives<TaskFolderShow> for Reads {
    fn give(&self, input: TaskFolderShowInput) -> Result<(), TaskFolderFailure> {
        let id = task_of(input.task.as_str())?;
        let reads = self.clone();
        (self.needs.later)(Box::new(move || {
            let shown = match reads.work.task_worktree(id) {
                Ok(of) if of.is_there => crate::vault::select_in_file_manager(&of.folder),
                _ => Err("it is not there".into()),
            };
            if let Err(error) = shown {
                log::warn!("the folder of a task was not shown: {error}");
            }
        }));
        Ok(())
    }
}
