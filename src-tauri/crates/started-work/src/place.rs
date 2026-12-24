//! Where the folder of a work stands now, as Git and the disk say it.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};

use confined_files::{ProbeFacts, ProbeFolder, composed_name, is_same_folder};

use crate::answers::{Place, Refusal};
use crate::project::{Checkout, is_something_at};
use crate::tasks::Settings;

/// A look at several works, which asks each repository once.
pub(crate) struct Look<'a> {
    settings: &'a Settings,
    repositories: HashMap<PathBuf, Result<Checkout, Refusal>>,
}

pub(crate) struct Seen {
    pub(crate) place: Place,
    /// The folder as Git spells it, where Git lists one there.
    pub(crate) own_path: Option<PathBuf>,
    /// Git's whole list has no such worktree and nothing stands at its folder.
    pub(crate) is_over: bool,
}

impl Seen {
    fn at(place: Place) -> Self {
        Self {
            place,
            own_path: None,
            is_over: false,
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
        let checkout = match self.repository(repository, folder) {
            Ok(checkout) => checkout,
            Err(Refusal::NotGranted) => return Seen::at(Place::NotGranted),
            Err(_) => return Seen::at(Place::RepositoryNotFound),
        };
        let mut listed = checkout.folders.iter();
        if let Some(own) = listed.find(|one| is_same_place(&one.path, folder)) {
            let place = match stands(&own.path) {
                _ if own.is_unfinished => Place::Unfinished,
                None => Place::Unknown,
                Some(false) => gone(checkout, branch),
                Some(true) if is_worktree_of(&own.path, checkout.shared()) => Place::There,
                Some(true) => Place::NotItsCheckout,
            };
            return Seen {
                own_path: Some(own.path.clone()),
                ..Seen::at(place)
            };
        }
        // Git lists the main checkout first, and a branch taken up there is no moved worktree.
        let mut others = checkout.folders.iter().skip(1);
        if let Some(other) = others.find(|one| one.branch.as_deref() == Some(branch)) {
            let to = other.path.clone();
            return Seen::at(Place::Moved { to });
        }
        let entries = whole_list(checkout);
        match (stands(folder), entries) {
            (Some(true), Some(_)) => Seen::at(Place::NotItsCheckout),
            (Some(false), Some(entries)) if !entries.iter().any(|one| may_be_of(one, folder)) => {
                Seen {
                    is_over: true,
                    ..Seen::at(gone(checkout, branch))
                }
            }
            _ => Seen::at(Place::Unknown),
        }
    }

    /// The work may have been started from another worktree, which is gone by now. Its own folder
    /// then names the main checkout, which has to be granted as well.
    fn repository(&mut self, repository: &Path, folder: &Path) -> &Result<Checkout, Refusal> {
        let settings = self.settings;
        self.repositories
            .entry(repository.to_path_buf())
            .or_insert_with(|| {
                if is_something_at(repository) {
                    return Checkout::granted(repository, settings);
                }
                main_checkout_named_by(folder)
                    .filter(|main| is_something_at(main))
                    .map_or(Err(Refusal::NoRepository), |main| {
                        Checkout::granted(&main, settings)
                    })
            })
    }
}

/// `None` where the disk does not say.
fn stands(folder: &Path) -> Option<bool> {
    let (above, name) = folder.parent().zip(folder.file_name())?;
    match ProbeFolder::open(above).and_then(|above| above.facts(&name.to_string_lossy())) {
        Ok(facts) => Some(facts.is_some()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Some(false),
        Err(_) => None,
    }
}

/// A folder that is gone has only its spelling left to compare, which Git may compose another way.
fn is_same_place(one: &Path, other: &Path) -> bool {
    let composed = |path: &Path| composed_name(&path.to_string_lossy()).into_owned();
    is_same_folder(one, other) || composed(one) == composed(other)
}

/// The names under which the repository keeps its worktrees, if Git's list has one for each: Git
/// leaves one it cannot read out of the list without a word.
fn whole_list(checkout: &Checkout) -> Option<Vec<String>> {
    const ENTRIES: &str = "worktrees";
    let shared = ProbeFolder::open(checkout.shared()).ok()?;
    let entries = match shared.facts(ENTRIES).ok()? {
        Some(_) => shared.list(ENTRIES).ok()?,
        None => Vec::new(),
    };
    // The list begins with the main checkout.
    (entries.len() + 1 == checkout.folders.len())
        .then(|| entries.into_iter().map(|entry| entry.name).collect())
}

/// Git names an entry after the folder it was made for, with a number where that name is in use, and
/// moves no entry with its folder.
fn may_be_of(entry: &str, folder: &Path) -> bool {
    let name = folder.file_name().unwrap_or_default().to_string_lossy();
    composed_name(entry)
        .strip_prefix(&*composed_name(&name))
        .is_some_and(|number| number.bytes().all(|byte| byte.is_ascii_digit()))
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

/// The repository that the `.git` file of a worktree names, read as text: Git runs in no folder of
/// which nobody knows yet whose it is.
fn repository_named_by(folder: &Path) -> Option<PathBuf> {
    const LONGEST_FILE: u64 = 16 * 1024;
    let text = ProbeFolder::open(folder)
        .and_then(|folder| folder.read_prefix(".git", LONGEST_FILE))
        .ok()?;
    let text = String::from_utf8(text).ok()?;
    let entry = folder.join(
        text.strip_prefix("gitdir: ")?
            .trim_end_matches(['\n', '\r']),
    );
    let entries = entry
        .parent()
        .filter(|above| above.ends_with("worktrees"))?;
    entries.parent().map(Path::to_path_buf)
}

fn main_checkout_named_by(folder: &Path) -> Option<PathBuf> {
    let shared = repository_named_by(folder).filter(|shared| shared.ends_with(".git"))?;
    shared.parent().map(Path::to_path_buf)
}

/// Git goes on listing a folder that was replaced by hand.
fn is_worktree_of(folder: &Path, shared: &Path) -> bool {
    repository_named_by(folder).is_some_and(|named| is_same_folder(&named, shared))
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
