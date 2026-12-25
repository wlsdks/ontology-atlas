use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod taught_job_tests;

act_door::operations! {
    pub(crate) register for Reads;
    fetch organization_job::OrganizationJob;
    query organization_job_answer::OrganizationJobAnswer;
    fetch organization_job_copy::OrganizationJobCopy;
    fetch organization_job_linked::OrganizationJobLinked;
    fetch organization_job_renamed::OrganizationJobRenamed;
    fetch organization_job_request::OrganizationJobRequest;
    fetch organization_jobs::OrganizationJobs;
}
