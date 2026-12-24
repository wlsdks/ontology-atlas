use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use organization_documents::FieldNames;

use crate::organization::jobs::{JobFailure, JobPath, job_at, jobs_of};
use crate::organization::reads::Reads;
use crate::vault::asked_vault::AskedVault;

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
    typed_by: Text<100>,
    day: Text<100>,
}

impl Operation for OrganizationJobCopy {
    const NAME: &'static str = "organization_job_copy";
    const SUMMARY: &'static str =
        "One taught job as text to paste, with who decided and who typed each rule.";
}

impl Fetch for OrganizationJobCopy {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = OrganizationJobCopyInput;
    type Output = String;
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
    ) -> Result<String, Halt<JobFailure>> {
        let folder = jobs_of(&input.vault_path).map_err(Halt::Refused)?;
        let job = job_at(&folder, &input.job_path).map_err(Halt::Refused)?;
        Ok(job.file.copy_text(&FieldNames {
            question: input.labels.question.as_str(),
            decided_by: input.labels.decided_by.as_str(),
            typed_by: input.labels.typed_by.as_str(),
            day: input.labels.day.as_str(),
        }))
    }
}
