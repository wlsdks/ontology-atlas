//! Where the folder of a work stands now, as Git and the disk say it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use confined_files::{ProbeFacts, ProbeFolder, is_same_folder};

use crate::answers::{Place, Refusal};
use crate::git::{Git, listed_folders};
use crate::project::{Checkout, absolute, is_something_at, main_checkout, top_of};
use crate::tasks::Settings;

/// A look at several works, which asks each repository once.
pub(crate) struct Look<'a> {
    settings: &'a Settings,
    repositories: HashMap<PathBuf, Result<Checkout, Refusal>>,
}

pub(crate) struct Seen {
    pub(crate) place: Place,
    /// Whether Git lists the worktree, here or elsewhere. True where Git could not be asked.
    pub(crate) is_listed: bool,
}

impl Seen {
    fn listed(place: Place) -> Self {
        Self {
            place,
            is_listed: true,
        }
    }
}

impl<'a> Look<'a> {
    pub(crate) fn new(settings: &'a Settings) -> Self {
        Self {
            settings,
            repositories: HashMap::new(),
        }
    }

    pub(crate) fn at(&mut self, repository: &Path, folder: &Path, branch: &str) -> Seen {
        let settings = self.settings;
        let checkout = match self.repository(repository, folder) {
            Ok(checkout) => checkout,
            Err(Refusal::NotGranted) => return Seen::listed(Place::NotGranted),
            Err(_) => return Seen::listed(Place::RepositoryNotFound),
        };
        let mut listed = checkout.folders.iter();
        if let Some(own) = listed.find(|one| is_same_folder(&one.path, folder)) {
            return Seen::listed(if own.is_unfinished {
                Place::Unfinished
            } else {
                stands_there(checkout, &own.path, branch, settings)
            });
        }
        // Git lists the main checkout first, and a branch taken up there is no moved worktree.
        let mut others = checkout.folders.iter().skip(1);
        if let Some(other) = others.find(|one| one.branch.as_deref() == Some(branch)) {
            let to = other.path.clone();
            return Seen::listed(Place::Moved { to });
        }
        let place = if is_something_at(folder) {
            Place::NotItsCheckout
        } else {
            gone(checkout, branch)
        };
        Seen {
            place,
            is_listed: false,
        }
    }

    /// The work may have been started from another worktree, which is gone by now. Its own folder
    /// then names the main checkout, which has to be granted as well.
    fn repository(&mut self, repository: &Path, folder: &Path) -> &Result<Checkout, Refusal> {
        let settings = self.settings;
        self.repositories
            .entry(repository.to_path_buf())
            .or_insert_with(|| {
                let asked = Checkout::granted(repository, settings);
                if asked.is_ok() || is_something_at(repository) {
                    return asked;
                }
                match main_checkout_of(folder, settings) {
                    Some(main) => Checkout::granted(&main, settings),
                    None => asked,
                }
            })
    }
}

fn main_checkout_of(folder: &Path, settings: &Settings) -> Option<PathBuf> {
    let git = Git::at(folder, (settings.environment)());
    main_checkout(&listed_folders(&git)?, settings)
}

fn gone(checkout: &Checkout, branch: &str) -> Place {
    let reference = format!("refs/heads/{branch}");
    let answer = checkout
        .git
        .run(&["show-ref", "--verify", "--quiet", &reference]);
    Place::Gone {
        branch_is_there: answer.is_some_and(|answer| answer.success()),
    }
}

/// Git goes on listing a folder that was removed or replaced by hand.
fn stands_there(checkout: &Checkout, folder: &Path, branch: &str, settings: &Settings) -> Place {
    if !is_something_at(folder) {
        return gone(checkout, branch);
    }
    if !is_something_at(&folder.join(".git")) {
        return Place::NotItsCheckout;
    }
    let git = Git::at(folder, (settings.environment)());
    let Some((top, shared)) = top_of(&git).zip(absolute(&git, "--git-common-dir")) else {
        return Place::NotItsCheckout;
    };
    if is_same_folder(&top, folder) && is_same_folder(&shared, checkout.shared()) {
        Place::There
    } else {
        Place::NotItsCheckout
    }
}

/// What the disk alone says of the folder and its repository. Git is asked again once it changes.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Glance {
    is_granted: bool,
    of_the_folder: Option<ProbeFacts>,
    of_the_repository: Option<ProbeFacts>,
}

impl Glance {
    pub(crate) fn at(repository: &Path, folder: &Path, settings: &Settings) -> Self {
        let git_entry = |folder: &Path| ProbeFolder::open(folder).ok()?.facts(".git").ok()?;
        Self {
            is_granted: (settings.is_granted)(repository),
            of_the_folder: git_entry(folder),
            of_the_repository: git_entry(repository).map(|facts| ProbeFacts {
                // The repository's own folder changes with every commit.
                modified_ms: 0,
                size: 0,
                ..facts
            }),
        }
    }
}
