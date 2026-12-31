//! Whether the base branch has the work of a commit whose history it has not.

use std::path::Path;

use atlas_contract::{Budget, Halt};
pub use main_line::InMain;
use main_line::{Question, as_other_commits};

use crate::runner::{LocalReadFailure, answer_about_main, lone_read_budget};

/// Whether `base` has the work of `commit`, asked at the top of a worktree of the repository whose Git
/// folder is `common`. `changed` are the files it changed since the two parted, where they were read.
pub fn work_in_base(
    top: &Path,
    common: &Path,
    base: &str,
    commit: &str,
    changed: Option<&[String]>,
    budget: &Budget,
) -> Result<InMain, Halt<LocalReadFailure>> {
    let ask = |question: &Question<'_>| answer_about_main(top, question, budget);
    as_other_commits(&ask, &common.join("objects"), base, commit, changed)
}

/// [`work_in_base`] for a caller whose own answer has no deadline. A late Git does not know.
pub fn lone_work_in_base(top: &Path, common: &Path, base: &str, commit: &str) -> InMain {
    work_in_base(top, common, base, commit, None, &lone_read_budget()).unwrap_or(InMain::NotKnown)
}
