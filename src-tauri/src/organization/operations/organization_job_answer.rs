use atlas_contract::{
    Answers, FailureClass, FailureCode, List, Operation, Query, Text, lists_codes, wire,
};
use organization_documents::{JobAnswer, JobRun, judge_answer};

use crate::organization::reads::Reads;

/// More lines than any request asks for, and more text than any line of an answer has.
type AnswerLines = List<Text<200_000>, 1_000>;

pub(crate) struct OrganizationJobAnswer;

#[wire(input)]
pub(crate) struct OrganizationJobAnswerInput {
    /// The `run` its request came with.
    run: Text<20_000>,
    /// Every line of the answer so far, in the order they came.
    lines: AnswerLines,
}

/// `run` is not one a request came with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct RunNotKnown;

#[lists_codes]
impl FailureCode for RunNotKnown {
    fn code(&self) -> &'static str {
        "job-run-not-known"
    }

    fn class(&self) -> FailureClass {
        FailureClass::Invalid
    }
}

impl Operation for OrganizationJobAnswer {
    const NAME: &'static str = "organization_job_answer";
    const SUMMARY: &'static str = "What an agent program answered to one request so far: results, questions and refused lines.";
}

impl Query for OrganizationJobAnswer {
    const NEVER_WAITS: &'static str = "it reads only the lines it is handed";
    type Input = OrganizationJobAnswerInput;
    type Output = JobAnswer;
    type Failure = RunNotKnown;
}

impl Answers<OrganizationJobAnswer> for Reads {
    fn answer(&self, input: OrganizationJobAnswerInput) -> Result<JobAnswer, RunNotKnown> {
        let run = JobRun::of_token(input.run.as_str()).ok_or(RunNotKnown)?;
        Ok(judge_answer(
            &run,
            input.lines.as_slice().iter().map(Text::as_str),
        ))
    }
}
