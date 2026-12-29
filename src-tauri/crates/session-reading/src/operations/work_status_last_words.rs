use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::agent_sessions;
use crate::last_words::LastWords;
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::running::Running;

/// Of the one session the person opened, and only while they leave this read on: an ask that names no
/// session lets go of what is held.
pub(crate) struct WorkStatusLastWords;

#[wire(input)]
pub(crate) struct WorkStatusLastWordsInput {
    pub(crate) repository_path: AskedRepository,
    /// The process of the opened session; left out as it is closed or this read switched off.
    pub(crate) opened_pid: Option<u32>,
}

impl Operation for WorkStatusLastWords {
    const NAME: &'static str = "work_status_last_words";
    const SUMMARY: &'static str = "What the person last asked of the opened session and what its agent answered since, masked and cut.";
}

impl Fetch for WorkStatusLastWords {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusLastWordsInput;
    type Output = LastWords;
    type Failure = Infallible;

    fn subject(input: &WorkStatusLastWordsInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusLastWords> for Running {
    fn fetch(
        &self,
        input: WorkStatusLastWordsInput,
        _: &Budget,
    ) -> Result<LastWords, Halt<Infallible>> {
        let Some(pid) = input.opened_pid else {
            agent_sessions::forget_last_words();
            return Ok(LastWords::NotRead);
        };
        Ok(input
            .repository_path
            .granted()
            .map_or(LastWords::NotRead, |root| {
                agent_sessions::last_words(&root, pid)
            }))
    }
}
