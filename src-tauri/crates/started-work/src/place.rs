//! Where the folder of a work stands now, as Git and the disk say it.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};

use confined_files::{
    ProbeFacts, ProbeFolder, composed_name, is_checkout_of, is_same_folder, real_path,
};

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
        seen_in(checkout, folder, branch)
    }

    /// The commit the work's branch began at.
    pub(crate) fn first_commit(
        &mut self,
        repository: &Path,
        folder: &Path,
        branch: &str,
    ) -> Option<String> {
        let checkout = self.repository(repository, folder).as_ref().ok()?;
        checkout.git.first_commit_of(branch)
    }

    /// The work may have been started from another worktree, which is gone by now. Its own folder
    /// then names the main checkout, which has to be granted as well.
    fn repository(&mut self, repository: &Path, folder: &Path) -> &Result<Checkout, Refusal> {
        let settings = self.settings;
        // Remembered by where Git is asked: another work's folder may name what this one's no longer does.
        let asked = if is_something_at(repository) {
            repository.to_path_buf()
        } else {
            main_checkout_named_by(folder).unwrap_or_else(|| repository.to_path_buf())
        };
        self.repositories.entry(asked).or_insert_with_key(|asked| {
            if is_something_at(asked) {
                Checkout::granted(asked, settings)
            } else {
                Err(Refusal::NoRepository)
            }
        })
    }
}

/// Where Git and the disk say the folder of a work of this repository stands.
pub(crate) fn seen_in(checkout: &Checkout, folder: &Path, branch: &str) -> Seen {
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
        (Some(false), Some(entries))
            if !entries
                .iter()
                .any(|one| may_be_of(one, folder, checkout.shared())) =>
        {
            Seen {
                is_over: true,
                ..Seen::at(gone(checkout, branch))
            }
        }
        _ => Seen::at(Place::Unknown),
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
pub(crate) fn is_same_place(one: &Path, other: &Path) -> bool {
    let composed = |path: &Path| composed_name(&path.to_string_lossy()).into_owned();
    is_same_folder(one, other) || composed(one) == composed(other)
}

const ENTRIES: &str = "worktrees";
/// A `.git` or `gitdir` file holds one path; a larger one is none of Git's.
const LONGEST_FILE: u64 = 16 * 1024;

/// The names under which the repository keeps its worktrees, if Git's list has one for each: Git
/// leaves one it cannot read out of the list without a word.
fn whole_list(checkout: &Checkout) -> Option<Vec<String>> {
    let shared = ProbeFolder::open(checkout.shared()).ok()?;
    let mut entries = match shared.facts(ENTRIES).ok()? {
        Some(_) => shared.list(ENTRIES).ok()?,
        None => Vec::new(),
    };
    entries.retain(|entry| entry.is_directory);
    // The list begins with the main checkout.
    (entries.len() + 1 == checkout.folders.len())
        .then(|| entries.into_iter().map(|entry| entry.name).collect())
}

/// Git names an entry after the folder it was made for, with a number where that name is in use, and
/// moves no entry with its folder.
fn may_be_of(entry: &str, folder: &Path, shared: &Path) -> bool {
    let name = folder.file_name().unwrap_or_default().to_string_lossy();
    match composed_name(entry).strip_prefix(&*composed_name(&name)) {
        Some("") => true,
        Some(number) if number.bytes().all(|byte| byte.is_ascii_digit()) => {
            !is_named_as_its_folder(entry, shared)
        }
        _ => false,
    }
}

/// `issue-123` is the entry of a folder `issue-123`, and no second one of `issue-12`.
fn is_named_as_its_folder(entry: &str, shared: &Path) -> bool {
    let text = ProbeFolder::open(shared)
        .and_then(|shared| shared.read_prefix(&format!("{ENTRIES}/{entry}/gitdir"), LONGEST_FILE));
    let text = text.ok().and_then(|text| String::from_utf8(text).ok());
    let named = text.as_deref().map(|text| Path::new(text.trim_end()));
    let name = named
        .and_then(Path::parent)
        .and_then(Path::file_name)
        .map(|name| name.to_string_lossy());
    name.is_some_and(|name| composed_name(&name) == composed_name(entry))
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
    let entry = entry_named_by(folder)?;
    let entries = entry.parent().filter(|above| above.ends_with(ENTRIES))?;
    entries.parent().map(Path::to_path_buf)
}

/// What the repository keeps of the worktree, by the `.git` file of that.
pub(crate) fn entry_named_by(folder: &Path) -> Option<PathBuf> {
    let text = ProbeFolder::open(folder)
        .and_then(|folder| folder.read_prefix(".git", LONGEST_FILE))
        .ok()?;
    let text = String::from_utf8(text).ok()?;
    let entry = text.strip_prefix("gitdir: ")?;
    Some(folder.join(entry.trim_end_matches(['\n', '\r'])))
}

/// `Checkout::granted` asks Git whether it is one. A submodule's repository names its checkout.
fn main_checkout_named_by(folder: &Path) -> Option<PathBuf> {
    const NAMES_ITS_CHECKOUT: &str = "worktree = ";
    let shared = repository_named_by(folder)?;
    if shared.ends_with(".git") {
        return shared.parent().map(Path::to_path_buf);
    }
    let config = ProbeFolder::open(&shared)
        .and_then(|shared| shared.read_prefix("config", LONGEST_FILE))
        .ok()?;
    let config = String::from_utf8(config).ok()?;
    let mut lines = config.lines().map(str::trim);
    let named = lines.find_map(|line| line.strip_prefix(NAMES_ITS_CHECKOUT))?;
    real_path(&shared.join(named)).ok()
}

/// Git goes on listing a folder that was replaced by hand.
pub(crate) fn is_worktree_of(folder: &Path, shared: &Path) -> bool {
    repository_named_by(folder).is_some_and(|named| is_same_folder(&named, shared))
}

/// Whether `folder` and what the repository `shared` keeps of it name each other. No Git runs.
pub(crate) fn is_the_worktree_named(folder: &Path, shared: &Path) -> bool {
    entry_named_by(folder).is_some_and(|entry| is_checkout_of(folder, &entry, shared, None))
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
