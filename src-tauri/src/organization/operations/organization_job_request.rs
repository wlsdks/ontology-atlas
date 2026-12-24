use std::collections::BTreeMap;
use std::time::Duration;

use atlas_contract::{
    Budget, Count, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, Text,
    lists_codes, wire,
};
use organization_documents::{
    JobCase, JobRequest, KeepRefusal, RulesFile, cases_request, first_request, read_cases,
};
use uuid::Uuid;

use crate::organization::jobs::{
    AskedJob, CaseAgain, CasesAgain, JobFailure, Typed, job_at, jobs_of,
};
use crate::organization::reads::Reads;
use crate::vault::AskedVault;

pub(crate) struct OrganizationJobRequest;

#[wire(input)]
pub(crate) struct OrganizationJobRequestInput {
    vault_path: AskedVault,
    ask: JobAsk,
}

#[wire(input)]
pub(crate) enum JobAsk {
    /// What the job is, and made-up cases of it done.
    First { sentence: Typed },
    /// Cases done under what is settled of the job.
    Cases { job: AskedJob, cases: AskedCases },
}

#[wire(input)]
pub(crate) enum AskedCases {
    /// What the person put in: one case, or several with an empty line between.
    Pasted { text: Text<2_000_000> },
    /// Cases of the page, each under its number.
    Again { cases: CasesAgain },
}

/// What to send, and what checks the answer.
#[wire(output)]
pub(crate) struct JobPrompt {
    prompt: String,
    /// Hand it back with the lines of this prompt's answer. The page reads nothing in it.
    run: String,
    /// The cases as they are sent, masked; none for a first request.
    cases: Vec<JobCase>,
    /// How many cases were put in.
    total: Count,
    /// What was put in past the most one request takes, as it was typed and so not masked.
    rest: String,
}

/// Why nothing can be sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RequestFailure {
    Job(JobFailure),
    /// The job's name is empty or too long.
    JobName,
    /// The sentence says nothing.
    JobSentence,
    /// No case says anything.
    NoCases,
}

#[lists_codes]
impl FailureCode for RequestFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Job(failure) => failure.code(),
            Self::JobName => "job-name",
            Self::JobSentence => "job-sentence",
            Self::NoCases => "no-cases",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Job(failure) => failure.class(),
            Self::JobName | Self::JobSentence | Self::NoCases => FailureClass::Invalid,
        }
    }
}

impl Operation for OrganizationJobRequest {
    const NAME: &'static str = "organization_job_request";
    const SUMMARY: &'static str =
        "What to send to an agent program to try or do a job, with every case masked.";
}

impl Fetch for OrganizationJobRequest {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = OrganizationJobRequestInput;
    type Output = JobPrompt;
    type Failure = RequestFailure;

    fn subject(input: &OrganizationJobRequestInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<OrganizationJobRequest> for Reads {
    fn fetch(
        &self,
        input: OrganizationJobRequestInput,
        _: &Budget,
    ) -> Result<JobPrompt, Halt<RequestFailure>> {
        prompt_for(&input.vault_path, &input.ask).map_err(Halt::Refused)
    }
}

/// The start of every line's id: two requests never share one, so the lines of an older answer
/// count for nothing in a newer run.
fn new_mark() -> String {
    let mut mark = Uuid::new_v4().simple().to_string();
    mark.truncate(6);
    mark
}

fn prompt_for(vault: &AskedVault, ask: &JobAsk) -> Result<JobPrompt, RequestFailure> {
    let folder = jobs_of(vault).map_err(RequestFailure::Job)?;
    let (job, asked) = match ask {
        JobAsk::First { sentence } => {
            let request =
                first_request(sentence.as_str(), &new_mark()).ok_or(RequestFailure::JobSentence)?;
            return Ok(JobPrompt::of(request, Vec::new(), 0, ""));
        }
        JobAsk::Cases { job, cases } => (job, cases),
    };
    let unkept;
    let file = match job {
        AskedJob::Kept { job_path } => {
            &job_at(&folder, job_path).map_err(RequestFailure::Job)?.file
        }
        AskedJob::New { name, sentence } => {
            unkept =
                RulesFile::of_sentence(name.as_str(), sentence.as_str()).map_err(|refusal| {
                    match refusal {
                        KeepRefusal::Sentence => RequestFailure::JobSentence,
                        _ => RequestFailure::JobName,
                    }
                })?;
            &unkept
        }
    };
    let mut present = BTreeMap::new();
    let (cases, total, rest) = match asked {
        AskedCases::Pasted { text } => {
            let read = read_cases(text.as_str());
            (read.taken, read.total, read.rest)
        }
        AskedCases::Again { cases } => {
            present.extend(cases.as_slice().iter().filter_map(CaseAgain::present));
            let cases: Vec<_> = cases
                .as_slice()
                .iter()
                .filter_map(CaseAgain::case)
                .collect();
            let total = cases.len();
            (cases, total, "")
        }
    };
    if cases.is_empty() {
        return Err(RequestFailure::NoCases);
    }
    let request = cases_request(file, &cases, &present, &new_mark());
    Ok(JobPrompt::of(request, cases, total, rest))
}

impl JobPrompt {
    fn of(request: JobRequest, cases: Vec<JobCase>, total: usize, rest: &str) -> Self {
        Self {
            run: request.run.to_token(),
            prompt: request.prompt,
            cases,
            total: Count::of(total as u64),
            rest: rest.to_string(),
        }
    }
}
