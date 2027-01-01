use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::github_checks::By;
use crate::github_checks::shown::{GithubFailure, GithubRuns};
use crate::reads::Reads;
use granted_vault::AskedVault;

pub(crate) struct GitGithubRuns;

#[wire(input)]
pub(crate) struct GitGithubRunsInput {
    pub(crate) vault_path: AskedVault,
}

#[wire(output)]
pub(crate) enum GitGithubRunsRead {
    Answered { ok: GithubRuns },
    Failed { why: GithubFailure },
}

impl Operation for GitGithubRuns {
    const NAME: &'static str = "git_github_runs";
    const SUMMARY: &'static str = "Which commits passed CI, from the newest 100 runs on GitHub: one request, only on a press.";
}

impl Fetch for GitGithubRuns {
    /// A request may wait for the one before it, and each takes up to 15 seconds.
    const DEADLINE: Duration = Duration::from_secs(40);
    type Input = GitGithubRunsInput;
    type Output = GitGithubRunsRead;
    type Failure = Infallible;

    fn subject(input: &GitGithubRunsInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GitGithubRuns> for Reads {
    fn fetch(
        &self,
        input: GitGithubRunsInput,
        budget: &Budget,
    ) -> Result<GitGithubRunsRead, Halt<Infallible>> {
        Ok(
            match self.github.runs(By::Press, &input.vault_path, budget) {
                Ok(ok) => GitGithubRunsRead::Answered { ok },
                Err(why) => GitGithubRunsRead::Failed { why },
            },
        )
    }
}
