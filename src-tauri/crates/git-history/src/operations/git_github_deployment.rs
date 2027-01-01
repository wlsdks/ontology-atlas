use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::github_checks::By;
use crate::github_checks::shown::{DeploymentArrival, GithubFailure};
use crate::reads::Reads;
use granted_vault::AskedVault;

/// GitHub counts them, and none is longer.
const LONGEST_ID: usize = 20;

pub(crate) struct GitGithubDeployment;

#[wire(input)]
pub(crate) struct GitGithubDeploymentInput {
    pub(crate) vault_path: AskedVault,
    pub(crate) deployment_id: Text<LONGEST_ID>,
}

#[wire(output)]
pub(crate) enum GitGithubDeploymentRead {
    Answered { ok: DeploymentArrival },
    Failed { why: GithubFailure },
}

impl Operation for GitGithubDeployment {
    const NAME: &'static str = "git_github_deployment";
    const SUMMARY: &'static str = "Whether one deployment that the last answer named has arrived: one request, only on a press.";
}

impl Fetch for GitGithubDeployment {
    /// A request may wait for the one before it, and each takes up to 15 seconds.
    const DEADLINE: Duration = Duration::from_secs(40);
    type Input = GitGithubDeploymentInput;
    type Output = GitGithubDeploymentRead;
    type Failure = Infallible;

    fn subject(input: &GitGithubDeploymentInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GitGithubDeployment> for Reads {
    fn fetch(
        &self,
        input: GitGithubDeploymentInput,
        budget: &Budget,
    ) -> Result<GitGithubDeploymentRead, Halt<Infallible>> {
        Ok(
            match self.github.arrival(
                By::Press,
                &input.vault_path,
                input.deployment_id.as_str(),
                budget,
            ) {
                Ok(ok) => GitGithubDeploymentRead::Answered { ok },
                Err(why) => GitGithubDeploymentRead::Failed { why },
            },
        )
    }
}
