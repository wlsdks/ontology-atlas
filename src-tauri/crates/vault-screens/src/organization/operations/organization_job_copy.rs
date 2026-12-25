use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use organization_documents::CopyNames;

use crate::organization::jobs::{JobFailure, JobPath, job_at, jobs_of};
use crate::organization::reads::Reads;
use granted_vault::AskedVault;

pub(crate) struct OrganizationJobCopy;

#[wire(input)]
pub(crate) struct OrganizationJobCopyInput {
    vault_path: AskedVault,
    job_path: JobPath,
    labels: CopyLabels,
}

/// What each line under a rule is called, in the reader's language.
#[wire(input)]
pub(crate) struct CopyLabels {
    question: Text<100>,
    decided_by: Text<100>,
    day: Text<100>,
}

#[wire(output)]
pub(crate) struct CopiedJob {
    text: String,
    /// Parts of the file that could not be read, so the text lacks them.
    left_out: Count,
}

impl Operation for OrganizationJobCopy {
    const NAME: &'static str = "organization_job_copy";
    const SUMMARY: &'static str =
        "The standing rules of a taught job as text to paste, with who decided each.";
}

impl Fetch for OrganizationJobCopy {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = OrganizationJobCopyInput;
    type Output = CopiedJob;
    type Failure = JobFailure;

    fn subject(input: &OrganizationJobCopyInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<OrganizationJobCopy> for Reads {
    fn fetch(
        &self,
        input: OrganizationJobCopyInput,
        _: &Budget,
    ) -> Result<CopiedJob, Halt<JobFailure>> {
        let folder = jobs_of(&input.vault_path).map_err(Halt::Refused)?;
        let job = job_at(&folder, &input.job_path).map_err(Halt::Refused)?;
        let text = job.file.copy_text(&CopyNames {
            question: input.labels.question.as_str(),
            decided_by: input.labels.decided_by.as_str(),
            day: input.labels.day.as_str(),
        });
        let left_out = u64::try_from(job.file.not_read.len()).unwrap_or(u64::MAX);
        Ok(CopiedJob {
            text,
            left_out: Count::of(left_out),
        })
    }
}
