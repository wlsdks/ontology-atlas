use std::sync::Arc;

use crate::branch_tree::shown::KeptTrees;
use crate::github_checks::GithubChecks;

/// Who answers this crate's operations. Each reads the repository again but for the tree of branches,
/// whose last answers it keeps, and for what GitHub answered, which only a press asks again.
#[derive(Clone, Default)]
pub struct Reads {
    pub(crate) trees: Arc<KeptTrees>,
    pub(crate) github: Arc<GithubChecks>,
}
