use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Moment, Operation, Subject, Text, wire};
use granted_vault::AskedVault;

use crate::github_checks::follow::{About, Followed};
use crate::github_checks::shown::GithubFailure;
use crate::reads::Reads;

const LONGEST_ID: usize = 20;
const MOST_OPEN: usize = 20;

pub(crate) struct GitGithubFollow;

#[wire(input)]
pub(crate) struct GitGithubFollowInput {
    pub(crate) vault_path: AskedVault,
    /// How long ago the person last pushed from the page, for the runs of a push start soon after it.
    pub(crate) pushed_seconds_ago: Option<u32>,
    /// The runs that are open on the page.
    pub(crate) open_runs: List<Text<LONGEST_ID>, MOST_OPEN>,
}

#[wire(output)]
pub(crate) enum GitGithubFollowRead {
    /// Nobody switched it on for this repository, so nothing was asked.
    Off,
    /// Nothing is due before `next_at`, so nothing was asked.
    Waits { next_at: Moment },
    /// The folder or Git could not be read, so nothing was asked; that may pass.
    Unread,
    Asked {
        /// What was asked about; the answer is known from now on.
        about: About,
        failure: Option<GithubFailure>,
        next_at: Moment,
    },
}

impl Operation for GitGithubFollow {
    const NAME: &'static str = "git_github_follow";
    const SUMMARY: &'static str = "Asks GitHub the one thing that is due, where a person switched that on for the repository; else nothing.";
}

impl Fetch for GitGithubFollow {
    /// A request may wait for the one before it, and each takes up to 15 seconds.
    const DEADLINE: Duration = Duration::from_secs(40);
    type Input = GitGithubFollowInput;
    type Output = GitGithubFollowRead;
    type Failure = Infallible;

    fn subject(input: &GitGithubFollowInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<GitGithubFollow> for Reads {
    fn fetch(
        &self,
        input: GitGithubFollowInput,
        budget: &Budget,
    ) -> Result<GitGithubFollowRead, Halt<Infallible>> {
        let open: Vec<&str> = input
            .open_runs
            .as_slice()
            .iter()
            .map(Text::as_str)
            .collect();
        let followed =
            self.github
                .follow(&input.vault_path, input.pushed_seconds_ago, &open, budget);
        Ok(match followed {
            Followed::Off => GitGithubFollowRead::Off,
            Followed::Waits { next_at } => GitGithubFollowRead::Waits { next_at },
            Followed::Unread => GitGithubFollowRead::Unread,
            Followed::Asked {
                about,
                failure,
                next_at,
            } => GitGithubFollowRead::Asked {
                about,
                failure,
                next_at,
            },
        })
    }
}
