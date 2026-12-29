use std::convert::Infallible;
use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use started_work::{ProjectCommand, ProjectFolder, Refusal, StartedWork};

/// A path is no longer on any system Atlas runs on.
const LONGEST_PATH: usize = 4096;

pub(crate) struct ProjectStart;

#[wire(input)]
pub(crate) struct ProjectStartInput {
    /// A folder the person opened. Terminals open by the id that comes back, and by no path.
    folder: Text<LONGEST_PATH>,
}

#[wire(output)]
pub(crate) enum ProjectStartOutput {
    Read { project: Box<OwnFolder> },
    Unread { why: NoTerminalHere },
}

#[wire(output)]
pub(crate) struct OwnFolder {
    /// `started_work_open_terminal` takes it as it takes a task's.
    id: OwnFolderId,
    folder: String,
    /// Null without Git, or while no branch is checked out.
    branch: Option<String>,
    /// Of `package.json`, three at most.
    commands: Vec<StartCommand>,
    /// Those that run there, in the order they were opened.
    terminals: Vec<OwnTerminal>,
    /// Which account the project's new tasks open on cannot be told: a terminal here is on the terminal's own.
    is_account_unknown: bool,
}

#[wire(output)]
pub(crate) struct OwnTerminal {
    terminal: String,
    /// A terminal opened now would be on the same account.
    is_on_account: bool,
}

#[wire(output)]
pub(crate) struct OwnFolderId(String);

#[wire(output)]
pub(crate) struct StartCommand {
    /// What a press types.
    line: String,
    /// The script's text without its secrets and with what it hides spelled out, to show.
    text: String,
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NoTerminalHere {
    NotSupportedHere,
    NotGranted,
    FolderGone,
}

impl Operation for ProjectStart {
    const NAME: &'static str = "project_start";
    const SUMMARY: &'static str =
        "What a terminal in the folder of an opened project can start, and which run there.";
}

impl Fetch for ProjectStart {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = ProjectStartInput;
    type Output = ProjectStartOutput;
    type Failure = Infallible;

    fn subject(input: &ProjectStartInput) -> Option<Subject> {
        Some(Subject::of(input.folder.as_str()))
    }
}

impl Fetches<ProjectStart> for StartedWork {
    fn fetch(
        &self,
        input: ProjectStartInput,
        _: &Budget,
    ) -> Result<ProjectStartOutput, Halt<Infallible>> {
        Ok(
            match self.project_folder(Path::new(input.folder.as_str())) {
                Ok(project) => ProjectStartOutput::Read {
                    project: Box::new(project.into()),
                },
                Err(why) => ProjectStartOutput::Unread { why: why.into() },
            },
        )
    }
}

impl From<ProjectFolder> for OwnFolder {
    fn from(project: ProjectFolder) -> Self {
        let terminals = project.terminals.into_iter();
        Self {
            id: OwnFolderId(project.id.to_string()),
            folder: project.folder.display().to_string(),
            branch: project.branch,
            commands: project.commands.into_iter().map(Into::into).collect(),
            terminals: terminals
                .map(|one| OwnTerminal {
                    terminal: one.id,
                    is_on_account: one.is_on_account,
                })
                .collect(),
            is_account_unknown: project.is_account_unknown,
        }
    }
}

impl From<ProjectCommand> for StartCommand {
    fn from(ProjectCommand { line, text }: ProjectCommand) -> Self {
        Self { line, text }
    }
}

impl From<Refusal> for NoTerminalHere {
    fn from(why: Refusal) -> Self {
        match why {
            Refusal::NotSupportedHere => Self::NotSupportedHere,
            Refusal::NotGranted => Self::NotGranted,
            _ => Self::FolderGone,
        }
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "project_start_tests.rs"]
pub(super) mod tests;
