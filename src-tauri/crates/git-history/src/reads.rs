use std::path::Path;
use std::sync::Arc;

use crate::branch_tree::shown::KeptTrees;
use crate::github_checks::GithubChecks;
use crate::new_project::NewProjects;

/// Who answers this crate's operations. Each reads the repository again but for the tree of branches,
/// whose last answers it keeps, and for what GitHub answered, which a press asks again, or a switch that a
/// person turned on.
#[derive(Clone, Default)]
pub struct Reads {
    pub(crate) trees: Arc<KeptTrees>,
    pub(crate) github: Arc<GithubChecks>,
    pub(crate) new_projects: NewProjects,
}

impl Reads {
    /// `app_folder` holds what a person switched on for a repository; without one nothing is ever on.
    pub fn beside(new_projects: NewProjects, app_folder: Option<&Path>) -> Self {
        Self {
            new_projects,
            github: Arc::new(GithubChecks::beside(app_folder)),
            ..Self::default()
        }
    }
}
