use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};
use organization_documents::{FolderWorks, JobFileProblem, NamedWork, RulesDocument};

use crate::organization::jobs::{JobFailure, jobs_in, root_of};
use crate::organization::reads::Reads;
use granted_vault::AskedVault;

pub(crate) struct OrganizationJobs;

#[wire(input)]
pub(crate) struct OrganizationJobsInput {
    vault_path: AskedVault,
}

/// The jobs of one folder, by file name.
#[wire(output)]
pub(crate) struct JobList {
    jobs: Vec<ListedJob>,
    not_read: Vec<JobNotRead>,
}

#[wire(output)]
pub(crate) struct ListedJob {
    job_path: String,
    name: String,
    /// The day of its last answer, `YYYY-MM-DD`; `null` with no entry.
    last_day: Option<String>,
    /// The work of the folder its file says it is; `null` too when that document is gone.
    work: Option<LinkedWork>,
}

/// The work of the folder a job was taught for.
#[wire(output)]
pub(crate) struct LinkedWork {
    /// Its document's path, without `.md`.
    path: String,
    title: String,
}

/// A file among the jobs that does not read as one.
#[wire(output)]
pub(crate) struct JobNotRead {
    job_path: String,
    reason: JobFileProblem,
}

impl ListedJob {
    fn of(document: &RulesDocument, works: &FolderWorks<'_>) -> Self {
        let file = &document.file;
        Self {
            job_path: document.path.clone(),
            name: file.title.clone(),
            last_day: file.entries.iter().map(|entry| entry.day.clone()).max(),
            work: file
                .work
                .as_deref()
                .and_then(|work| works.work(work))
                .map(|NamedWork { path, title }| LinkedWork { path, title }),
        }
    }
}

impl Operation for OrganizationJobs {
    const NAME: &'static str = "organization_jobs";
    const SUMMARY: &'static str =
        "The jobs a person taught the AI in one folder, and the files that do not read as one.";
}

impl Fetch for OrganizationJobs {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = OrganizationJobsInput;
    type Output = JobList;
    type Failure = JobFailure;

    fn subject(input: &OrganizationJobsInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<OrganizationJobs> for Reads {
    fn fetch(&self, input: OrganizationJobsInput, _: &Budget) -> Result<JobList, Halt<JobFailure>> {
        let root = root_of(&input.vault_path).map_err(Halt::Refused)?;
        let folder = jobs_in(&root).map_err(Halt::Refused)?;
        let works =
            FolderWorks::read(&root).map_err(|_| Halt::Refused(JobFailure::JobsUnreadable))?;
        Ok(JobList {
            jobs: folder
                .documents
                .iter()
                .map(|document| ListedJob::of(document, &works))
                .collect(),
            not_read: folder
                .not_read
                .into_iter()
                .map(|(job_path, reason)| JobNotRead { job_path, reason })
                .collect(),
        })
    }
}
