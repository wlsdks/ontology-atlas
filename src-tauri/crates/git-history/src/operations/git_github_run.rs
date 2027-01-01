use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::github_checks::By;
use crate::github_checks::shown::{GithubFailure, GithubRunJobs};
use crate::reads::Reads;
use granted_vault::AskedVault;

/// GitHub counts them, and none is longer.
const LONGEST_ID: usize = 20;

pub(crate) struct GitGithubRun;

#[wire(input)]
pub(crate) struct GitGithubRunInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) run_id: Text<LONGEST_ID>,
    /// Of a run that had not ended when it was asked.
    pub(crate) again: bool,
}

#[wire(output)]
pub(crate) enum GitGithubRunRead {
    Answered { ok: GithubRunJobs },
    Failed { why: GithubFailure },
}

impl Operation for GitGithubRun {
    const NAME: &'static str = "git_github_run";
    const SUMMARY: &'static str =
        "The jobs of one run that the last answer named: at most one request, only on a press.";
}

impl Fetch for GitGithubRun {
    /// A request may wait for the one before it, and each takes up to 15 seconds.
    const DEADLINE: Duration = Duration::from_secs(40);
    type Input = GitGithubRunInput;
    type Output = GitGithubRunRead;
    type Failure = Infallible;

    fn subject(input: &GitGithubRunInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GitGithubRun> for Reads {
    fn fetch(
        &self,
        input: GitGithubRunInput,
        budget: &Budget,
    ) -> Result<GitGithubRunRead, Halt<Infallible>> {
        Ok(
            match self.github.run(
                By::Press,
                &input.vault_path,
                input.run_id.as_str(),
                input.again,
                budget,
            ) {
                Ok(ok) => GitGithubRunRead::Answered { ok },
                Err(why) => GitGithubRunRead::Failed { why },
            },
        )
    }
}
