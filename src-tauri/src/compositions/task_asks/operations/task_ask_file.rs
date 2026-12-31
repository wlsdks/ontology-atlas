use std::convert::Infallible;
use std::path::Path;
use std::time::{Duration, Instant};

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Operation, Text, wire};
use changed_file::Shows;
use confined_files::{PlainParts, ProbeFolder, RepositoryFileRefusal};

use crate::compositions::task_asks::reads::Reads;
use crate::compositions::task_asks::talks::AskedFile;

const LONGEST_ID: usize = 64;
/// More than a person reads through before an answer.
const MOST_BYTES: u64 = 1024 * 1024;
/// How far a NUL is looked for, by which Git too calls a file binary.
const BINARY_WITHIN: usize = 8000;
/// The lines are worth more than what Git says of them, so it holds them up no longer.
const LONGEST_ASK_OF_GIT: Duration = Duration::from_millis(800);

pub(crate) struct TaskAskFile;

#[wire(input)]
pub(crate) struct TaskAskFileInput {
    /// As the list of requests has it. Which file is meant is taken from the request, never from the page.
    ask: Text<LONGEST_ID>,
}

#[wire(output)]
pub(crate) enum TaskAskFileOutput {
    /// Nothing is there yet, so nothing goes.
    New,
    /// Something is there, and this is what would become of it.
    There {
        /// How many lines it has now.
        lines: Count,
        /// As the rows of a changed file. Null where neither text has a line.
        shows: Option<Shows>,
        /// Whether the newest commit of the branch has it as it is now, so that Git could give it back. Null
        /// where Git does not say.
        is_committed: Option<bool>,
    },
    /// Something is there, or may be, and its text is not told.
    NotShown { why: NotShown },
    /// No request of this id waits to write a whole file.
    NotAsked,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NotShown {
    /// Its name says that it may hold a secret.
    Secret,
    Binary,
    TooLarge,
    /// It lies outside the folder of the task.
    Outside,
    /// It is a link, or one leads to it.
    Link,
    Unreadable,
}

impl Operation for TaskAskFile {
    const NAME: &'static str = "task_ask_file";
    const SUMMARY: &'static str = "What would become of a file that the agent of a started task asks to write anew, line by line, or why that is not shown.";
}

impl Fetch for TaskAskFile {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TaskAskFileInput;
    type Output = TaskAskFileOutput;
    type Failure = Infallible;
}

impl Fetches<TaskAskFile> for Reads {
    fn fetch(
        &self,
        TaskAskFileInput { ask }: TaskAskFileInput,
        budget: &Budget,
    ) -> Result<TaskAskFileOutput, Halt<Infallible>> {
        let last_moment = Instant::now() + budget.left()?.min(LONGEST_ASK_OF_GIT);
        let is_committed = |folder: &Path, file: &str, text: &[u8]| {
            let environment = (self.app.environment)();
            hardened_git::ending_by(Some(last_moment), || {
                changed_file::is_in_newest_commit(
                    environment,
                    folder,
                    file,
                    text,
                    LONGEST_ASK_OF_GIT,
                )
            })
        };
        let asked = self.talks.file_asked_for(ask.as_str());
        Ok(asked.map_or(TaskAskFileOutput::NotAsked, |asked| {
            what_would_become_of(asked, self.app.is_withheld, is_committed)
        }))
    }
}

fn what_would_become_of(
    AskedFile { folder, file, text }: AskedFile,
    is_withheld: fn(&str) -> bool,
    is_committed: impl FnOnce(&Path, &str, &[u8]) -> Option<bool>,
) -> TaskAskFileOutput {
    let not_shown = |why| TaskAskFileOutput::NotShown { why };
    if Path::new(&file).has_root() {
        return not_shown(NotShown::Outside);
    }
    // Before anything is looked for: that a file with such a name is there says something too.
    if is_withheld(&file) {
        return not_shown(NotShown::Secret);
    }
    let parts: Vec<&str> = file.split('/').collect();
    let (Ok(parts), Ok(opened)) = (PlainParts::new(&parts), ProbeFolder::open(&folder)) else {
        return not_shown(NotShown::Unreadable);
    };
    match opened.read_judged_file(&parts, MOST_BYTES, &is_withheld) {
        Ok(read) if read.bytes.iter().take(BINARY_WITHIN).any(|byte| *byte == 0) => {
            not_shown(NotShown::Binary)
        }
        Ok(read) if std::str::from_utf8(&read.bytes).is_err() => not_shown(NotShown::Binary),
        Ok(read) => TaskAskFileOutput::There {
            lines: lines_in(&read.bytes),
            is_committed: is_committed(&folder, &file, &read.bytes),
            shows: changed_file::between(read.bytes, text.into_bytes()),
        },
        Err(RepositoryFileRefusal::NotFound) => TaskAskFileOutput::New,
        Err(RepositoryFileRefusal::ThroughLink) => not_shown(NotShown::Link),
        Err(RepositoryFileRefusal::HiddenOrCredential) => not_shown(NotShown::Secret),
        Err(RepositoryFileRefusal::TooLarge) => not_shown(NotShown::TooLarge),
        Err(
            RepositoryFileRefusal::NotRegular
            | RepositoryFileRefusal::Changed
            | RepositoryFileRefusal::Unreadable,
        ) => not_shown(NotShown::Unreadable),
    }
}

fn lines_in(text: &[u8]) -> Count {
    let lines = text.split_inclusive(|byte| *byte == b'\n').count();
    Count::of(u64::try_from(lines).unwrap_or(u64::MAX))
}

#[cfg(all(test, target_os = "macos"))]
#[path = "task_ask_file_tests.rs"]
mod tests;
