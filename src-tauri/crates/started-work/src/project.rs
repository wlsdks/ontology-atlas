//! What Git and the disk say of a project before a task is started in it.

use std::path::{Path, PathBuf};
use std::time::Duration;

use confined_files::{
    EntryKind, ProbeFolder, composed_name, folded_name, has_no_git_entry, is_repository_top_of,
    is_same_folder,
};

use crate::answers::{BaseGone, LeftOut, Refusal, StartingPoint};
use crate::branch_name::{behind, collide, folder_name, holds, numbered};
use crate::chosen_place::{self, Stands};
use crate::git::{FindBase, Git, ListedFolder, listed_folders};
use crate::project_settings::Kept;
use crate::tasks::Settings;

const REMOTE_BRANCHES: &str = "refs/remotes/";
const LOCAL_BRANCHES: &str = "refs/heads/";
const TAGS: &str = "refs/tags/";
/// How long a look for ignored files may keep the person waiting.
const LOOK_FOR_IGNORED: Duration = Duration::from_secs(2);

pub(crate) struct Project {
    /// The top of the checkout the person asked in.
    pub(crate) top: PathBuf,
    /// The Git folder that every worktree of the project shares; it tells one project from another.
    pub(crate) shared: PathBuf,
    /// What was asked of it, in place of Atlas's own way.
    pub(crate) wanted: Kept,
    /// Where the project's worktrees stand: the folder the person picked, or `<main checkout>-worktrees`.
    place: PathBuf,
    pub(crate) from: StartingPoint,
    /// The branch that was wanted is not there, so `from` is Atlas's own.
    pub(crate) base_gone: Option<BaseGone>,
    /// Every branch, here and on a remote, by its plain name.
    branches: Vec<String>,
    /// Tags, and the branches of remotes with the remote's name before them. A branch of the same
    /// name can be made, and Git then calls it ambiguous.
    namesakes: Vec<String>,
    /// The full names of the branches a task can start at or go on with.
    references: Vec<String>,
    /// The folder of every worktree Git knows, also of one that is gone from the disk.
    folders: Vec<ListedFolder>,
}

/// Branches and folders of tasks that are being made now.
#[derive(Debug, Default)]
pub(crate) struct Reserved {
    /// Of the same project.
    pub(crate) branches: Vec<String>,
    /// Of every project, since two may have one place.
    pub(crate) folders: Vec<PathBuf>,
}

/// A checkout the person granted, and the repository it belongs to.
pub(crate) struct Checkout {
    pub(crate) top: PathBuf,
    shared: PathBuf,
    pub(crate) is_linked: bool,
    pub(crate) git: Git,
    pub(crate) folders: Vec<ListedFolder>,
}

impl Checkout {
    /// The Git folder that every worktree of the repository shares.
    pub(crate) fn shared(&self) -> &Path {
        &self.shared
    }

    /// The checkout `asked` is in. Its top has to be granted itself, and known to the repository it
    /// names: the one line of a `.git` file may name any repository on this computer.
    pub(crate) fn granted(asked: &Path, settings: &Settings) -> Result<Self, Refusal> {
        if !(settings.is_granted)(asked) {
            return Err(Refusal::NotGranted);
        }
        let top = top_of(&Git::at(asked, (settings.environment)()))
            .filter(|top| is_repository_top_of(top, asked))
            .ok_or(Refusal::NoRepository)?;
        if !(settings.is_granted)(&top) {
            return Err(Refusal::NotGranted);
        }
        let git = Git::at(&top, (settings.environment)());
        let own = absolute(&git, "--git-dir").ok_or(Refusal::NoRepository)?;
        let shared = absolute(&git, "--git-common-dir").ok_or(Refusal::NoRepository)?;
        let folders = listed_folders(&git).ok_or(Refusal::NoRepository)?;
        let is_linked = own != shared;
        let is_known = if is_linked {
            folders.iter().any(|one| is_same_folder(&one.path, &top))
        } else {
            holds_its_repository(&top) || is_submodule(&git, &top, &shared)
        };
        if !is_known || !keeps_its_own_names(&shared) {
            return Err(Refusal::NotItsCheckout);
        }
        Ok(Self {
            top,
            shared,
            is_linked,
            git,
            folders,
        })
    }
}

pub(crate) fn absolute(git: &Git, what: &str) -> Option<PathBuf> {
    git.line(&["rev-parse", "--path-format=absolute", what])
        .map(PathBuf::from)
}

pub(crate) fn top_of(git: &Git) -> Option<PathBuf> {
    absolute(git, "--show-toplevel")
}

/// The repository is a folder in the checkout itself, and no link to another one's.
fn holds_its_repository(top: &Path) -> bool {
    let kind = ProbeFolder::open(top).and_then(|top| top.facts(".git"));
    matches!(kind, Ok(Some(facts)) if facts.kind == EntryKind::Directory)
}

/// Where these are links, a new branch is written into the repository they lead to.
fn keeps_its_own_names(shared: &Path) -> bool {
    ["objects", "refs"].iter().all(|part| {
        let kind = ProbeFolder::open(shared).and_then(|shared| shared.facts(part));
        matches!(kind, Ok(Some(facts)) if facts.kind == EntryKind::Directory)
    })
}

/// A submodule's repository lies in the outer one and names its checkout from there.
fn is_submodule(git: &Git, top: &Path, shared: &Path) -> bool {
    git.line(&["config", "--get", "core.worktree"])
        .is_some_and(|checkout| is_same_folder(&shared.join(checkout), top))
}

impl Project {
    /// `wants` says what is asked of the project whose worktrees share the folder it is given.
    pub(crate) fn read(
        asked: &Path,
        settings: &Settings,
        wants: impl FnOnce(&Path) -> Result<Kept, Refusal>,
    ) -> Result<Self, Refusal> {
        let Checkout {
            top,
            shared,
            is_linked,
            git,
            folders,
        } = Checkout::granted(asked, settings)?;
        let wanted = wants(&shared)?;
        let place = if let Some(place) = &wanted.place {
            let inside = match chosen_place::stands(place, settings) {
                Stands::Usable => None,
                Stands::Gone => Some(None),
                Stands::InsideAnother(repository) => Some(Some(repository)),
            };
            if let Some(inside) = inside {
                let folder = place.clone();
                return Err(Refusal::PlaceUnusable { folder, inside });
            }
            place.clone()
        } else {
            let main = is_linked.then(|| main_checkout(&folders, settings));
            let main = main.flatten().unwrap_or_else(|| top.clone());
            own_place(&main, settings)?
        };
        let Names {
            branches,
            namesakes,
            references,
        } = names(&git).ok_or(Refusal::NoRepository)?;
        let wanted_point = wanted.starting_point.as_ref().and_then(|reference| {
            let is_there = references.contains(reference);
            is_there.then(|| point_at(&git, &shared, reference))?
        });
        let (from, base_gone) = match (wanted_point, &wanted.starting_point) {
            (Some(from), _) => (from, None),
            (None, gone) => {
                let from = starting_point(&git, &shared, settings.base_line);
                let from = from.ok_or(Refusal::NoCommit)?;
                let base_gone = gone.as_deref().map(|gone| BaseGone {
                    branch: short_name(gone).to_string(),
                    base: from.name.clone(),
                });
                (from, base_gone)
            }
        };
        Ok(Self {
            top,
            shared,
            wanted,
            place,
            from,
            base_gone,
            branches,
            namesakes,
            references,
            folders,
        })
    }

    pub(crate) fn folder_of(&self, branch: &str) -> PathBuf {
        self.place.join(folder_name(branch))
    }

    pub(crate) fn has_reference(&self, reference: &str) -> bool {
        self.references.iter().any(|one| one == reference)
    }

    pub(crate) fn worktree_of(&self, branch: &str) -> Option<&ListedFolder> {
        let mut folders = self.folders.iter();
        folders.find(|one| one.branch.as_deref() == Some(branch))
    }

    /// The checkout the person asked in, or the main one, which Git lists first.
    pub(crate) fn is_own_checkout(&self, folder: &Path) -> bool {
        let main = self.folders.first().filter(|main| !main.is_bare);
        is_same_folder(folder, &self.top)
            || main.is_some_and(|main| is_same_folder(folder, &main.path))
    }

    /// The folder of `branch`, or the first of `name-2`, `name-3` where nothing stands or is about to.
    pub(crate) fn free_folder(
        &self,
        branch: &str,
        reserved: &Reserved,
        of_tasks: &[&Path],
    ) -> PathBuf {
        let mut number = 1;
        loop {
            let folder = self.folder_of(&numbered(branch, number));
            let is_of_a_task = of_tasks.iter().any(|one| is_same_name(one, &folder));
            if !is_of_a_task && !self.is_folder_taken(&folder, reserved) {
                return folder;
            }
            number += 1;
        }
    }

    fn is_folder_taken(&self, folder: &Path, reserved: &Reserved) -> bool {
        let mut listed = self.folders.iter();
        reserved.folders.iter().any(|one| is_same_name(one, folder))
            || listed.any(|listed| is_same_name(&listed.path, folder))
            || is_something_at(folder)
    }

    /// Whether new folders can still be made in a place the person picked.
    pub(crate) fn place_stands(&self, settings: &Settings) -> bool {
        self.wanted.place.is_none() || chosen_place::stands(&self.place, settings) == Stands::Usable
    }

    /// Whether a branch or a folder has this name, or one that Git or the disk takes for it.
    pub(crate) fn is_taken(&self, branch: &str, reserved: &Reserved) -> bool {
        let folder = self.folder_of(branch);
        let same_name = |other: &String| folded_name(other) == folded_name(branch);
        self.branches.iter().any(|one| collide(one, branch))
            || self.namesakes.iter().any(same_name)
            || reserved.branches.iter().any(|one| collide(one, branch))
            || self.is_folder_taken(&folder, reserved)
    }

    /// `name` behind `prefix`, or the first of `name-2`, `name-3` there that is free. Below another
    /// branch none is, so such a name loses its folders.
    pub(crate) fn free_name(&self, prefix: &str, name: &str, reserved: &Reserved) -> String {
        let name = behind(prefix, name);
        let whole = |number| format!("{prefix}{}", numbered(name, number));
        let first = whole(1);
        let mut branches = self.branches.iter().chain(&reserved.branches);
        let is_below = branches.any(|one| holds(one, &first));
        let mut number = 1;
        loop {
            let name = if is_below {
                folder_name(&whole(number))
            } else {
                whole(number)
            };
            if !self.is_taken(&name, reserved) {
                return name;
            }
            number += 1;
        }
    }
}

/// Whether a disk that looks past letter case takes the two for one.
fn is_same_name(one: &Path, other: &Path) -> bool {
    folded_name(&one.to_string_lossy()) == folded_name(&other.to_string_lossy())
}

/// Atlas's own place for the worktrees of the project of `main`.
pub(crate) fn own_place(main: &Path, settings: &Settings) -> Result<PathBuf, Refusal> {
    let beside = beside(main).ok_or(Refusal::NoRepository)?;
    let (around, name) = beside
        .parent()
        .zip(beside.file_name())
        .ok_or(Refusal::NoRepository)?;
    match repository_that_takes_in(around, Some(&name.to_string_lossy()), settings) {
        Some(repository) => Err(Refusal::InsideAnother { repository }),
        None => Ok(beside),
    }
}

/// `<name>-worktrees` next to the main checkout, as one name the disk holds.
fn beside(main: &Path) -> Option<PathBuf> {
    let name = composed_name(&main.file_name()?.to_string_lossy()).into_owned();
    Some(main.parent()?.join(format!("{name}-worktrees")))
}

/// The checkout a linked worktree belongs to: Git lists it first. A bare repository has none, and
/// for a submodule Git lists its Git folder there.
pub(crate) fn main_checkout(folders: &[ListedFolder], settings: &Settings) -> Option<PathBuf> {
    let first = folders.first().filter(|folder| !folder.is_bare)?;
    let top = top_of(&Git::at(&first.path, (settings.environment)()))?;
    is_repository_top_of(&top, &first.path).then_some(top)
}

/// The top of the checkout a new folder would lie in, below `below` in the folder `around` that is
/// there, unless it is ignored there, as in a home folder kept in Git. A bare repository takes nothing
/// in. Where Git reads none although a `.git` is there, that one counts.
pub(crate) fn repository_that_takes_in(
    around: &Path,
    below: Option<&str>,
    settings: &Settings,
) -> Option<PathBuf> {
    const ANY_FOLDER: &str = "any";
    let git = Git::at(around, (settings.environment)());
    let Some(top) = top_of(&git) else {
        if absolute(&git, "--git-dir").is_some() {
            return None;
        }
        let unread = around.ancestors().filter(|above| !has_no_git_entry(above));
        return unread.last().map(Path::to_path_buf);
    };
    let place = match below {
        Some(below) => format!("./{below}/{ANY_FOLDER}"),
        None => format!("./{ANY_FOLDER}"),
    };
    let answer = git.run(&["check-ignore", "--quiet", &place]);
    let is_ignored = answer.is_some_and(|answer| answer.success());
    (!is_ignored).then_some(top)
}

/// Whether the path names anything, a broken link too. A folder that cannot be looked into holds
/// what is unknown, and Git says so when it is asked to write there.
pub(crate) fn is_something_at(path: &Path) -> bool {
    let Some((above, name)) = path.parent().zip(path.file_name()) else {
        return true;
    };
    let Ok(above) = ProbeFolder::open(above) else {
        return false;
    };
    matches!(above.facts(&name.to_string_lossy()), Ok(Some(_)))
}

struct Names {
    branches: Vec<String>,
    namesakes: Vec<String>,
    /// The full names of the branches a task can start at.
    references: Vec<String>,
}

fn names(git: &Git) -> Option<Names> {
    let listing = git.text(&[
        "for-each-ref",
        "--format=%(refname)",
        LOCAL_BRANCHES,
        REMOTE_BRANCHES,
        TAGS,
    ])?;
    let (mut branches, mut namesakes) = (Vec::new(), Vec::new());
    for name in listing.lines() {
        if let Some(name) = name.strip_prefix(LOCAL_BRANCHES) {
            branches.push(name.to_string());
        } else if let Some(name) = name.strip_prefix(REMOTE_BRANCHES) {
            namesakes.push(name.to_string());
            branches.extend(name.split_once('/').map(|(_, branch)| branch.to_string()));
        } else if let Some(name) = name.strip_prefix(TAGS) {
            namesakes.push(name.to_string());
        }
    }
    let references = listing.lines().filter(|name| is_branch_reference(name));
    Some(Names {
        references: references.map(str::to_string).collect(),
        branches,
        namesakes,
    })
}

/// Whether `name` is the full name of a branch, here or of a remote. The `HEAD` of a remote is only
/// another name of one.
pub(crate) fn is_branch_reference(name: &str) -> bool {
    let is_clean = !name.chars().any(|one| one.is_control() || one == ' ');
    let of_a_remote = |name: &str| {
        let branch = name.split_once('/').map(|(_, branch)| branch);
        branch.is_some_and(|branch| !branch.is_empty() && branch != "HEAD")
    };
    let here = name.strip_prefix(LOCAL_BRANCHES);
    let there = name.strip_prefix(REMOTE_BRANCHES);
    is_clean && (here.is_some_and(|name| !name.is_empty()) || there.is_some_and(of_a_remote))
}

/// A branch as a person reads it: `develop`, `origin/develop`.
pub(crate) fn short_name(reference: &str) -> &str {
    let of_a_remote = reference.strip_prefix(REMOTE_BRANCHES);
    of_a_remote
        .or_else(|| reference.strip_prefix(LOCAL_BRANCHES))
        .unwrap_or(reference)
}

pub(crate) fn is_of_a_remote(reference: &str) -> bool {
    reference.starts_with(REMOTE_BRANCHES)
}

/// The branches a task can start at, by their full names, the newest commit first, and at most `most`.
pub(crate) fn newest_branches(git: &Git, most: usize) -> Option<Vec<String>> {
    let listing = git.text(&[
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname)",
        LOCAL_BRANCHES,
        REMOTE_BRANCHES,
    ])?;
    let branches = listing.lines().filter(|name| is_branch_reference(name));
    Some(branches.take(most).map(str::to_string).collect())
}

/// Atlas's own. `None` in a repository without a commit.
pub(crate) fn starting_point(
    git: &Git,
    shared: &Path,
    base_line: FindBase,
) -> Option<StartingPoint> {
    match base_line(&|args| git.text(args)) {
        Some(base) => {
            let mut point = point_at(git, shared, &base.reference)?;
            if !point.is_remote {
                point.name = base.branch;
            }
            Some(point)
        }
        None => point_at(git, shared, "HEAD"),
    }
}

/// `None` where no commit is at `reference`.
pub(crate) fn point_at(git: &Git, shared: &Path, reference: &str) -> Option<StartingPoint> {
    let said = git.line(&[
        "log",
        "-1",
        "--no-show-signature",
        "--format=%H %h %ct",
        reference,
        "--",
    ])?;
    let mut said = said.split(' ');
    let (commit, short, seconds) = (said.next()?, said.next()?, said.next()?);
    let is_remote = is_of_a_remote(reference);
    let name = if reference == "HEAD" {
        git.line(&["symbolic-ref", "--quiet", "--short", "HEAD"])
            .unwrap_or_else(|| short.to_string())
    } else {
        short_name(reference).to_string()
    };
    let fetched = name.split_once('/').filter(|_| is_remote);
    Some(StartingPoint {
        fetched_at: fetched.and_then(|(_, branch)| fetched_at(shared, branch)),
        name,
        is_remote,
        commit: commit.to_string(),
        committed_at: seconds.parse::<i64>().ok()?.saturating_mul(1_000),
    })
}

/// When `branch` was last fetched: the newest `FETCH_HEAD` that names it. Git writes one in the
/// worktree a fetch ran in.
fn fetched_at(shared: &Path, branch: &str) -> Option<i64> {
    let named = format!("branch '{branch}' of ");
    let fetched_in = |folder: &ProbeFolder| {
        const FETCH_HEAD: &str = "FETCH_HEAD";
        let list = folder.read_prefix(FETCH_HEAD, 1024 * 1024).ok()?;
        let facts = folder.facts(FETCH_HEAD).ok()??;
        String::from_utf8_lossy(&list)
            .contains(&named)
            .then_some(facts.modified_ms)
    };
    let worktrees = shared.join("worktrees");
    let own_folders = ProbeFolder::open(&worktrees).and_then(|folder| folder.list(""));
    let of_worktrees = own_folders.into_iter().flatten();
    ProbeFolder::open(shared)
        .into_iter()
        .chain(of_worktrees.filter_map(|entry| ProbeFolder::open(&worktrees.join(entry.name)).ok()))
        .filter_map(|folder| fetched_in(&folder))
        .max()
}

/// Whether the checkout holds files Git ignores.
pub(crate) fn left_out(top: &Path, settings: &Settings) -> LeftOut {
    let git = Git::at(top, (settings.environment)());
    let ignored = [
        "ls-files",
        "--others",
        "--ignored",
        "--exclude-standard",
        "--directory",
    ];
    match git.run_within(&ignored, Some(LOOK_FOR_IGNORED)) {
        Some(answer) if answer.success() && answer.stdout.is_empty() => LeftOut::Nothing,
        Some(answer) if answer.success() => LeftOut::IgnoredFiles,
        _ => LeftOut::Unknown,
    }
}
