use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};
use organization_documents::{JobEntry, NotRead};

use crate::organization::jobs::{JobFailure, JobPath, job_at, jobs_of};
use crate::organization::reads::Reads;
use crate::vault::asked_vault::AskedVault;

pub(crate) struct OrganizationJob;

#[wire(input)]
pub(crate) struct OrganizationJobInput {
    vault_path: AskedVault,
    job_path: JobPath,
}

#[wire(output)]
pub(crate) struct JobRules {
    job_path: String,
    name: String,
    /// The entries that stand, in the order they were kept. The first of a job Atlas made is the
    /// sentence the person said it in.
    rules: Vec<JobEntry>,
    not_read: Vec<NotRead>,
}

impl Operation for OrganizationJob {
    const NAME: &'static str = "organization_job";
    const SUMMARY: &'static str =
        "One taught job: the words that stand in its file, and the parts of it that are not read.";
}

impl Fetch for OrganizationJob {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = OrganizationJobInput;
    type Output = JobRules;
    type Failure = JobFailure;

    fn subject(input: &OrganizationJobInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<OrganizationJob> for Reads {
    fn fetch(&self, input: OrganizationJobInput, _: &Budget) -> Result<JobRules, Halt<JobFailure>> {
        let folder = jobs_of(&input.vault_path).map_err(Halt::Refused)?;
        let job = job_at(&folder, &input.job_path).map_err(Halt::Refused)?;
        Ok(JobRules {
            job_path: job.path.clone(),
            name: job.file.title.clone(),
            rules: job.file.standing().cloned().collect(),
            not_read: job.file.not_read.clone(),
        })
    }
}
