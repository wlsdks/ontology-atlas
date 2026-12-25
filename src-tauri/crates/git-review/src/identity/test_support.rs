//! The planted repository of a person, with what the tests of an identity read of it.

use std::ops::Deref;
use std::path::{Path, PathBuf};

use super::settings::Surroundings;
use shown_changes::test_support::of_a_person;

pub(super) struct Planted(of_a_person::Planted);

impl Deref for Planted {
    type Target = of_a_person::Planted;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl Planted {
    pub(super) fn new(label: &str) -> Self {
        Self(of_a_person::Planted::new(label))
    }

    pub(super) fn config(&self) -> PathBuf {
        self.work.join(".git").join("config")
    }

    pub(super) fn surroundings(&self) -> Surroundings {
        Surroundings::from(|name| self.variable(name))
    }

    /// Commits everything in `folder` and answers whom the commit is by.
    pub(super) fn committed_by(&self, folder: &Path) -> String {
        self.git_in(
            folder,
            &["commit", "-q", "--allow-empty", "-m", "by another program"],
        );
        self.git_in(folder, &["log", "-1", "--format=%an <%ae> %cn <%ce>"])
    }
}
