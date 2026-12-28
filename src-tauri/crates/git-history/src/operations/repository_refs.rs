use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::briefing::last_work::UnreadWork;
use crate::reads::Reads;
use crate::repository_refs::{ListedRefs, repository_refs};
use granted_vault::AskedVault;

pub(crate) struct RepositoryRefs;

#[wire(input)]
pub(crate) struct RepositoryRefsInput {
    pub(crate) vault_path: AskedVault,
}

#[wire(output)]
#[expect(
    clippy::large_enum_variant,
    reason = "one is made per read, and a wire type holds no Box"
)]
pub(crate) enum RepositoryRefsRead {
    Read { refs: ListedRefs },
    Unread { why: UnreadWork },
}

impl Operation for RepositoryRefs {
    const NAME: &'static str = "repository_refs";
    const SUMMARY: &'static str = "Where the open folder's repository stands, with its branches, remote branches, tags, stashes, worktrees and submodules.";
}

impl Fetch for RepositoryRefs {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = RepositoryRefsInput;
    type Output = RepositoryRefsRead;
    type Failure = Infallible;

    fn subject(input: &RepositoryRefsInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<RepositoryRefs> for Reads {
    fn fetch(
        &self,
        input: RepositoryRefsInput,
        budget: &Budget,
    ) -> Result<RepositoryRefsRead, Halt<Infallible>> {
        let read = input.vault_path.granted().map_err(|_| ());
        let read = read.and_then(|vault| repository_refs(&vault, budget).map_err(|_| ()));
        budget.left()?;
        Ok(read.into())
    }
}

impl From<Result<Option<ListedRefs>, ()>> for RepositoryRefsRead {
    fn from(read: Result<Option<ListedRefs>, ()>) -> Self {
        match read {
            Ok(Some(refs)) => Self::Read { refs },
            Ok(None) => Self::Unread {
                why: UnreadWork::NoHistory,
            },
            Err(()) => Self::Unread {
                why: UnreadWork::Unreadable,
            },
        }
    }
}
