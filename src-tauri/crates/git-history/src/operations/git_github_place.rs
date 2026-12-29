use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::github_checks::shown::GithubPlace;
use crate::reads::Reads;
use granted_vault::AskedVault;

pub(crate) struct GitGithubPlace;

#[wire(input)]
pub(crate) struct GitGithubPlaceInput {
    pub(crate) vault_path: AskedVault,
}

#[wire(output)]
#[expect(
    clippy::large_enum_variant,
    reason = "one is made per read, and a wire type holds no Box"
)]
pub(crate) enum GitGithubPlaceRead {
    Read {
        place: GithubPlace,
    },
    /// The folder or its Git could not be read.
    Unread,
}

impl Operation for GitGithubPlace {
    const NAME: &'static str = "git_github_place";
    const SUMMARY: &'static str = "Where the open folder's origin is, the last commits of its default branch and what GitHub answered last; asks GitHub nothing.";
}

impl Fetch for GitGithubPlace {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = GitGithubPlaceInput;
    type Output = GitGithubPlaceRead;
    type Failure = Infallible;

    fn subject(input: &GitGithubPlaceInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GitGithubPlace> for Reads {
    fn fetch(
        &self,
        input: GitGithubPlaceInput,
        budget: &Budget,
    ) -> Result<GitGithubPlaceRead, Halt<Infallible>> {
        let place = self.github.place(&input.vault_path, budget);
        budget.left()?;
        Ok(place.map_or(GitGithubPlaceRead::Unread, |place| {
            GitGithubPlaceRead::Read { place }
        }))
    }
}
