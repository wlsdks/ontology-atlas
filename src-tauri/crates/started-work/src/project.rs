//! What Git and the disk say of a project before a task is started in it.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::Duration;

use confined_files::{
    EntryKind, ProbeFolder, composed_name, folded_name, has_no_git_entry, is_repository_top_of,
    is_same_folder,
};

use crate::answers::{LeftOut, Refusal, StartingPoint};
use crate::branch_name::{collide, folder_name, holds, numbered};
use crate::git::{FindBase, Git, ListedFolder, listed_folders};
use crate::tasks::Settings;

const REMOTE_BRANCHES: &str = "refs/remotes/";
const LOCAL_BRANCHES: &str = "refs/heads/";
const TAGS: &str = "refs/tags/";
/// How long a look for ignored files may keep the person waiting.
const LOOK_FOR_IGNORED: Duration = Duration::from_secs(2);

pub(crate) struct Project {
    /// The top of the checkout the person asked in.
    pub(crate) top: PathBuf,
    /// The main checkout where the person granted it, else `top`: a linked one may be removed before
    /// the task is over.
    pub(crate) lasting: PathBuf,
    /// The Git folder that every worktree of the project shares; it tells one project from another.
    pub(crate) shared: PathBuf,
    /// Where the project's worktrees stand: `<main checkout>-worktrees`.
    beside: PathBuf,
    pub(crate) from: StartingPoint,
    /// Every branch, here and on a remote, by its plain name.
    branches: Vec<String>,
    /// Tags, and the branches of remotes with the remote's name before them. A branch of the same
    /// name can be made, and Git then calls it ambiguous.
    namesakes: Vec<String>,
    /// The folder of every worktree Git knows, also of one that is gone from the disk.
    folders: Vec<ListedFolder>,
}

/// A checkout the person granted, and the repository it belongs to.
pub(crate) struct Checkout {
    pub(crate) top: PathBuf,
    pub(crate) shared: PathBuf,
    is_linked: bool,
    pub(crate) git: Git,
    pub(crate) folders: Vec<ListedFolder>,
}

impl Checkout {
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

    /// The worktree of a task: the one at `folder`, else the one its branch is in after a move. Git
    /// lists the main checkout first, which is no task's.
    pub(crate) fn worktree_of(&self, folder: &Path, branch: &str) -> Option<&ListedFolder> {
        let linked = self.folders.get(1..).unwrap_or_default();
        let is_it = |one: &&ListedFolder| one.path == folder || is_same_folder(&one.path, folder);
        linked.iter().find(is_it).or_else(|| {
            linked
                .iter()
                .find(|one| one.branch.as_deref() == Some(branch))
        })
    }

    /// Git leaves out the worktrees whose records it may not read, and says nothing of it.
    pub(crate) fn could_list_every_worktree(&self) -> bool {
        let records = ProbeFolder::open(&self.shared).and_then(|shared| shared.list("worktrees"));
        records.map_or_else(|error| error.kind() == ErrorKind::NotFound, |_| true)
    }
}

fn absolute(git: &Git, what: &str) -> Option<PathBuf> {
    git.line(&["rev-parse", "--path-format=absolute", what])
        .map(PathBuf::from)
}

fn top_of(git: &Git) -> Option<PathBuf> {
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
    pub(crate) fn read(asked: &Path, settings: &Settings) -> Result<Self, Refusal> {
        let Checkout {
            top,
            shared,
            is_linked,
            git,
            folders,
        } = Checkout::granted(asked, settings)?;
        let main = is_linked.then(|| main_checkout(&folders, settings));
        let main = main.flatten().unwrap_or_else(|| top.clone());
        let beside = beside(&main).ok_or(Refusal::NoRepository)?;
        if let Some(repository) = repository_that_takes_in(&beside, settings) {
            return Err(Refusal::InsideAnother { repository });
        }
        let from = starting_point(&git, &shared, settings.base_line).ok_or(Refusal::NoCommit)?;
        let (branches, namesakes) = names(&git).ok_or(Refusal::NoRepository)?;
        let lasting = if (settings.is_granted)(&main) {
            main
        } else {
            top.clone()
        };
        Ok(Self {
            top,
            lasting,
            shared,
            beside,
            from,
            branches,
            namesakes,
            folders,
        })
    }

    pub(crate) fn folder_of(&self, branch: &str) -> PathBuf {
        self.beside.join(folder_name(branch))
    }

    /// Whether a branch or a folder has this name, or one that Git or the disk takes for it.
    /// `reserved` are the branches being made now.
    pub(crate) fn is_taken(&self, branch: &str, reserved: &[String]) -> bool {
        let folder = self.folder_of(branch);
        let same_folder = |other: &Path| {
            folded_name(&other.to_string_lossy()) == folded_name(&folder.to_string_lossy())
        };
        let same_name = |other: &String| folded_name(other) == folded_name(branch);
        self.branches.iter().any(|one| collide(one, branch))
            || self.namesakes.iter().any(same_name)
            || reserved
                .iter()
                .any(|one| collide(one, branch) || same_folder(&self.folder_of(one)))
            || self.folders.iter().any(|listed| same_folder(&listed.path))
            || is_something_at(&folder)
    }

    /// `name`, or the first of `name-2`, `name-3` that is free. Below another branch none is, so
    /// such a name loses its folders.
    pub(crate) fn free_name(&self, name: &str, reserved: &[String]) -> String {
        let is_below = self
            .branches
            .iter()
            .chain(reserved)
            .any(|one| holds(one, name));
        let flat = folder_name(name);
        let name = if is_below { &flat } else { name };
        let mut number = 1;
        loop {
            let name = numbered(name, number);
            if !self.is_taken(&name, reserved) {
                return name;
            }
            number += 1;
        }
    }
}

/// `<name>-worktrees` next to the main checkout, as one name the disk holds.
fn beside(main: &Path) -> Option<PathBuf> {
    let name = composed_name(&main.file_name()?.to_string_lossy()).into_owned();
    Some(main.parent()?.join(format!("{name}-worktrees")))
}

/// The checkout a linked worktree belongs to: Git lists it first. A bare repository has none, and
/// for a submodule Git lists its Git folder there.
fn main_checkout(folders: &[ListedFolder], settings: &Settings) -> Option<PathBuf> {
    let first = folders.first().filter(|folder| !folder.is_bare)?;
    let top = top_of(&Git::at(&first.path, (settings.environment)()))?;
    is_repository_top_of(&top, &first.path).then_some(top)
}

/// The top of the checkout the folder `beside` would lie in, unless it is ignored there, as in a home
/// folder kept in Git. A bare repository takes nothing in. Where Git
/// reads none although a `.git` is there, that one counts.
fn repository_that_takes_in(beside: &Path, settings: &Settings) -> Option<PathBuf> {
    const ANY_FOLDER: &str = "any";
    let around = beside.parent()?;
    let git = Git::at(around, (settings.environment)());
    let Some(top) = top_of(&git) else {
        if absolute(&git, "--git-dir").is_some() {
            return None;
        }
        let unread = around.ancestors().filter(|above| !has_no_git_entry(above));
        return unread.last().map(Path::to_path_buf);
    };
    let place = format!("./{}/{ANY_FOLDER}", beside.file_name()?.to_string_lossy());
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

/// The plain names of the branches, and the namesakes of a branch.
fn names(git: &Git) -> Option<(Vec<String>, Vec<String>)> {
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
    Some((branches, namesakes))
}

/// `None` in a repository without a commit.
fn starting_point(git: &Git, shared: &Path, base_line: FindBase) -> Option<StartingPoint> {
    let base = base_line(&|args| git.text(args));
    let reference = base.as_ref().map_or("HEAD", |base| &base.reference);
    let said = git.line(&[
        "log",
        "-1",
        "--no-show-signature",
        "--format=%H %h %ct",
        reference,
    ])?;
    let mut said = said.split(' ');
    let (commit, short, seconds) = (said.next()?, said.next()?, said.next()?);
    let remote = reference.strip_prefix(REMOTE_BRANCHES);
    let name = match (remote, &base) {
        (Some(remote), _) => remote.to_string(),
        (None, Some(base)) => base.branch.clone(),
        (None, None) => git
            .line(&["symbolic-ref", "--quiet", "--short", "HEAD"])
            .unwrap_or_else(|| short.to_string()),
    };
    Some(StartingPoint {
        fetched_at: base
            .as_ref()
            .filter(|_| remote.is_some())
            .and_then(|base| fetched_at(shared, &base.branch)),
        name,
        is_remote: remote.is_some(),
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
