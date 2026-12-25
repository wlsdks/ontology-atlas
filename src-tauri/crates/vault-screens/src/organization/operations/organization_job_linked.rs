use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, Text, lists_codes,
    wire,
};
use organization_documents::{FolderWorks, HeadShape, link_job};

use crate::organization::jobs::{DocumentPath, JobFailure, JobPath, job_at, jobs_in, root_of};
use crate::organization::reads::Reads;
use granted_vault::AskedVault;

pub(crate) struct OrganizationJobLinked;

#[wire(input)]
pub(crate) struct OrganizationJobLinkedInput {
    vault_path: AskedVault,
    job_path: JobPath,
    /// The work of the folder the job is; `null` for none.
    work: Option<DocumentPath>,
}

/// The page saves `after` over `before`, and to undo that, `before` over `after`.
#[wire(output)]
pub(crate) struct JobLinked {
    before: String,
    after: String,
}

/// Why the job is not tied to the work.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LinkFailure {
    Job(JobFailure),
    /// The folder has no work at the path.
    JobWorkMissing,
    /// The file writes its head in a way that does not read back with the line.
    JobHeadShape,
}

#[lists_codes]
impl FailureCode for LinkFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Job(failure) => failure.code(),
            Self::JobWorkMissing => "job-work-missing",
            Self::JobHeadShape => "job-head-shape",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Job(failure) => failure.class(),
            Self::JobWorkMissing => FailureClass::Changed,
            Self::JobHeadShape => FailureClass::Invalid,
        }
    }
}

impl Operation for OrganizationJobLinked {
    const NAME: &'static str = "organization_job_linked";
    const SUMMARY: &'static str = "The file of a taught job as it would read tied to a work of the folder, or to none; it writes nothing.";
}

impl Fetch for OrganizationJobLinked {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = OrganizationJobLinkedInput;
    type Output = JobLinked;
    type Failure = LinkFailure;

    fn subject(input: &OrganizationJobLinkedInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<OrganizationJobLinked> for Reads {
    fn fetch(
        &self,
        input: OrganizationJobLinkedInput,
        _: &Budget,
    ) -> Result<JobLinked, Halt<LinkFailure>> {
        let refused = |failure| Halt::Refused(LinkFailure::Job(failure));
        let root = root_of(&input.vault_path).map_err(refused)?;
        let folder = jobs_in(&root).map_err(refused)?;
        let held = job_at(&folder, &input.job_path).map_err(refused)?;
        let work = match input.work.as_ref().map(Text::as_str) {
            None => None,
            Some(path) => {
                let works =
                    FolderWorks::read(&root).map_err(|_| refused(JobFailure::JobsUnreadable))?;
                let work = works
                    .work(path)
                    .ok_or(Halt::Refused(LinkFailure::JobWorkMissing))?;
                Some(work.path)
            }
        };
        let linked = link_job(held, work.as_deref())
            .map_err(|HeadShape| Halt::Refused(LinkFailure::JobHeadShape))?;
        Ok(JobLinked {
            before: linked.before,
            after: linked.after,
        })
    }
}
