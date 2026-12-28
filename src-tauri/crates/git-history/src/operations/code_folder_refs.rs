use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use granted_vault::GrantedSource;

use super::repository_refs::{RepositoryRefs, RepositoryRefsRead};
use crate::reads::Reads;
use crate::repository_refs::repository_refs;

/// A path is no longer on any system Atlas runs on.
const LONGEST_PATH: usize = 4096;

/// [`RepositoryRefs`] of a folder the person connected as code, which is no opened folder.
pub(crate) struct CodeFolderRefs;

#[wire(input)]
pub(crate) struct CodeFolderRefsInput {
    repository_path: Text<LONGEST_PATH>,
}

impl Operation for CodeFolderRefs {
    const NAME: &'static str = "code_folder_refs";
    const SUMMARY: &'static str = "The branches a new worktree can start on, with what else the repository of a code folder names.";
}

impl Fetch for CodeFolderRefs {
    const DEADLINE: Duration = RepositoryRefs::DEADLINE;
    type Input = CodeFolderRefsInput;
    type Output = RepositoryRefsRead;
    type Failure = Infallible;

    fn subject(input: &CodeFolderRefsInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<CodeFolderRefs> for Reads {
    fn fetch(
        &self,
        input: CodeFolderRefsInput,
        budget: &Budget,
    ) -> Result<RepositoryRefsRead, Halt<Infallible>> {
        let folder = GrantedSource::named(input.repository_path.as_str()).map_err(|_| ());
        let read = folder.and_then(|folder| repository_refs(&folder, budget).map_err(|_| ()));
        budget.left()?;
        Ok(read.into())
    }
}
