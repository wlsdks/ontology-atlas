use std::sync::Arc;

use crate::branch_tree::shown::KeptTrees;
use crate::github_checks::GithubChecks;
use crate::new_project::NewProjects;

/// Who answers this crate's operations. Each reads the repository again but for the tree of branches,
/// whose last answers it keeps, and for what GitHub answered, which only a press asks again.
#[derive(Clone, Default)]
pub struct Reads {
    pub(crate) trees: Arc<KeptTrees>,
    pub(crate) github: Arc<GithubChecks>,
    pub(crate) new_projects: NewProjects,
}

impl Reads {
    pub fn beside(new_projects: NewProjects) -> Self {
        Self {
            new_projects,
            ..Self::default()
        }
    }
}
