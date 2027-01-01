use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::github_checks::By;
use crate::github_checks::shown::{GithubDeployments, GithubFailure};
use crate::reads::Reads;
use granted_vault::AskedVault;

pub(crate) struct GitGithubDeployments;

#[wire(input)]
pub(crate) struct GitGithubDeploymentsInput {
    pub(crate) vault_path: AskedVault,
}

#[wire(output)]
pub(crate) enum GitGithubDeploymentsRead {
    Answered { ok: GithubDeployments },
    Failed { why: GithubFailure },
}

impl Operation for GitGithubDeployments {
    const NAME: &'static str = "git_github_deployments";
    const SUMMARY: &'static str =
        "Which commit each environment on GitHub was sent last: one request, only on a press.";
}

impl Fetch for GitGithubDeployments {
    /// A request may wait for the one before it, and each takes up to 15 seconds.
    const DEADLINE: Duration = Duration::from_secs(40);
    type Input = GitGithubDeploymentsInput;
    type Output = GitGithubDeploymentsRead;
    type Failure = Infallible;

    fn subject(input: &GitGithubDeploymentsInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GitGithubDeployments> for Reads {
    fn fetch(
        &self,
        input: GitGithubDeploymentsInput,
        budget: &Budget,
    ) -> Result<GitGithubDeploymentsRead, Halt<Infallible>> {
        Ok(
            match self
                .github
                .deployments(By::Press, &input.vault_path, budget)
            {
                Ok(ok) => GitGithubDeploymentsRead::Answered { ok },
                Err(why) => GitGithubDeploymentsRead::Failed { why },
            },
        )
    }
}
