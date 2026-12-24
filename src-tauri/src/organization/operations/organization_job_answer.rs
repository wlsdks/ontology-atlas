use atlas_contract::{
    Answers, Definite, FailureClass, FailureCode, Operation, PageType, Query, Text, WireInput,
    lists_codes, wire,
};
use organization_documents::{JobAnswer, JobRun, judge_answer};
use serde::Deserialize;

use crate::organization::reads::Reads;

/// More lines than any request asks for, and more text than any answer has.
const MOST_LINES: usize = 1_000;
const MOST_BYTES: usize = 4 * 1024 * 1024;

pub(crate) struct OrganizationJobAnswer;

#[wire(input)]
pub(crate) struct OrganizationJobAnswerInput {
    /// The `run` its request came with.
    run: Text<20_000>,
    /// Every line of the answer so far, in the order they came.
    lines: AnswerLines,
}

#[derive(Debug, Deserialize, PageType)]
#[serde(try_from = "Vec<String>")]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AnswerLines(Vec<String>);

impl TryFrom<Vec<String>> for AnswerLines {
    type Error = &'static str;

    fn try_from(lines: Vec<String>) -> Result<Self, Self::Error> {
        let bytes: usize = lines.iter().map(String::len).sum();
        if lines.len() > MOST_LINES || bytes > MOST_BYTES {
            return Err("more than an answer has");
        }
        Ok(Self(lines))
    }
}

impl WireInput for AnswerLines {}
impl Definite for AnswerLines {}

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
    const SUMMARY: &'static str =
        "What an agent program answered to one request so far: results, questions and refused lines.";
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
        Ok(judge_answer(&run, input.lines.0.iter().map(String::as_str)))
    }
}
