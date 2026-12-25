use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};
use organization_documents::{KeepRefusal, rename_job};

use crate::organization::jobs::{JobFailure, JobPath, Typed, jobs_of};
use crate::organization::reads::Reads;
use crate::vault::AskedVault;

pub(crate) struct OrganizationJobRenamed;

#[wire(input)]
pub(crate) struct OrganizationJobRenamedInput {
    vault_path: AskedVault,
    job_path: JobPath,
    /// As the person typed it.
    name: Typed,
}

/// The page saves `after` over `before`, and to undo that, `before` over `after`.
#[wire(output)]
pub(crate) struct JobRenamed {
    /// The new name as the file has it: on one line, with identity numbers masked.
    name: String,
    before: String,
    after: String,
}

/// Why the job does not get the name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RenameFailure {
    Job(JobFailure),
    /// The name is empty, too long, or marks a blank.
    JobName,
    /// Another job of the folder has it.
    JobNameTaken,
    /// The file writes its title in a way that does not read back under the new name.
    JobTitleShape,
}

#[lists_codes]
impl FailureCode for RenameFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Job(failure) => failure.code(),
            Self::JobName => "job-name",
            Self::JobNameTaken => "job-name-taken",
            Self::JobTitleShape => "job-title-shape",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Job(failure) => failure.class(),
            Self::JobName | Self::JobNameTaken | Self::JobTitleShape => FailureClass::Invalid,
        }
    }
}

impl From<KeepRefusal> for RenameFailure {
    fn from(refusal: KeepRefusal) -> Self {
        match refusal {
            KeepRefusal::Name => Self::JobName,
            KeepRefusal::NameTaken => Self::JobNameTaken,
            KeepRefusal::NoJob => Self::Job(JobFailure::JobMissing),
            KeepRefusal::ReadBack => Self::JobTitleShape,
            _ => Self::Job(JobFailure::JobUnreadable),
        }
    }
}

impl Operation for OrganizationJobRenamed {
    const NAME: &'static str = "organization_job_renamed";
    const SUMMARY: &'static str =
        "The file of a taught job as it would read under another name; it writes nothing.";
}

impl Fetch for OrganizationJobRenamed {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = OrganizationJobRenamedInput;
    type Output = JobRenamed;
    type Failure = RenameFailure;

    fn subject(input: &OrganizationJobRenamedInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<OrganizationJobRenamed> for Reads {
    fn fetch(
        &self,
        input: OrganizationJobRenamedInput,
        _: &Budget,
    ) -> Result<JobRenamed, Halt<RenameFailure>> {
        let folder =
            jobs_of(&input.vault_path).map_err(|failure| Halt::Refused(RenameFailure::Job(failure)))?;
        let renamed = rename_job(&folder, input.job_path.as_str(), input.name.as_str())
            .map_err(|refusal| Halt::Refused(refusal.into()))?;
        Ok(JobRenamed {
            name: renamed.name,
            before: renamed.before,
            after: renamed.after,
        })
    }
}
