//! Why the folder of one worktree stays while a person clears it away on purpose, with its changes held
//! elsewhere (`docs/features/work-status.md`). Unlike the one-press cleanup it asks nothing of the
//! base branch, the folder may lie outside the repository, and what Git ignores there is named to be
//! held too.

use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};

use hardened_git::{ENTRIES_LOOKED_AT, repositories_inside};

use super::{
    Census, FilesNow, OperationInProgress, held_by, is_made_folder, names_a_secret, normalize,
    read, shortened, submodules,
};
use crate::cleanup::holders;
use crate::operations::{FetchState, KeptReason};

/// Finder writes one into any folder it shows.
const OF_THE_FINDER: &str = ".DS_Store";
/// More than this is not held, so that a press ends within its time and the repository stays small.
pub(super) const MOST_FILES: usize = 20_000;
pub(super) const MOST_BYTES: u64 = 200 * 1024 * 1024;

/// Some paths by name, and how many more there are.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Named {
    pub paths: Vec<String>,
    pub more: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Stays {
    /// An agent, a program or a shell works in it.
    Agent,
    Program,
    Terminal,
    Locked,
    /// A merge, a rebase or another act is not finished.
    Unfinished,
    HoldsWorktree(Named),
    Submodule,
    /// These are repositories of their own, whose history Git takes no notice of.
    Repositories(Named),
    /// No commit of the branch has these, and their names say that they hold a secret.
    Secret(Named),
    /// Git ignores these, and they are more than is held.
    TooMuch(Named),
    /// Only the repository's own settings name the program that writes these.
    Filtered(Named),
    /// It is the project's own folder, or Git lists no worktree there.
    NoWorktree,
    /// Git or the disk did not say, or there is more than Atlas looks through.
    Untold,
}

/// The files Git ignores in `folder`, for the caller to hold: without what a package manager or a build
/// makes again. An error where the folder stays.
pub fn ignored_files(folder: &Path) -> Result<Vec<String>, Stays> {
    ignored_files_beside(folder, true)
}

/// The same of a folder that is still worked in, for a question that names what goes before anything ends.
pub fn ignored_files_while_used(folder: &Path) -> Result<Vec<String>, Stays> {
    ignored_files_beside(folder, false)
}

fn ignored_files_beside(folder: &Path, holders_count: bool) -> Result<Vec<String>, Stays> {
    let holders = holders();
    // Without a fetch the base is as last seen, and nothing here is judged by it.
    let census =
        Census::read(folder, holders, None, FetchState::Failed).map_err(|_| Stays::Untold)?;
    let path = normalize(&folder.to_string_lossy());
    let (entry, id) = census
        .entries
        .iter()
        .find(|(entry, _)| normalize(&entry.path) == path)
        .ok_or(Stays::NoWorktree)?;
    if path == census.main {
        return Err(Stays::NoWorktree);
    }
    let (Some(id), Some(head)) = (id, &entry.head) else {
        return Err(Stays::Untold);
    };
    if entry.locked.is_some() {
        return Err(Stays::Locked);
    }
    let git_dir = census.git_dir(id);
    if OperationInProgress::in_git_dir(&git_dir).is_some() {
        return Err(Stays::Unfinished);
    }
    if let Some(why) = census
        .worktrees_inside(&path)
        .or_else(|| census.held(&path).filter(|_| holders_count))
        .or_else(|| census.filtered(head))
    {
        return Err(why.into());
    }
    let own = submodules(&path).ok_or(Stays::Untold)?;
    if !own.is_empty() || git_dir.join("modules").exists() {
        return Err(Stays::Submodule);
    }
    ignored_in(&path)
}

/// The same once the folder has another name, by which Git does not know it: whether anybody works in it
/// by now, and the ignored files it has now.
pub fn ignored_files_of_moved(folder: &Path) -> Result<Vec<String>, Stays> {
    let path = normalize(&folder.to_string_lossy());
    match held_by(holders().as_deref(), &path) {
        Some(why) => Err(why.into()),
        None => ignored_in(&path),
    }
}

/// Names that end so open something, beside those no agent may read. A mirror of the repository takes along
/// what Atlas holds in it, so such a file never gets there.
const OF_A_SECRET: [&str; 9] = [
    "cookie",
    "cookies",
    "credential",
    "credentials",
    "password",
    "passwords",
    "secret",
    "secrets",
    "token",
];
/// What such a value is kept in. A page or a program may well be named after a token and hold none.
const KEEPS_A_VALUE: [&str; 8] = ["", "cfg", "conf", "ini", "json", "toml", "txt", "yaml"];
const FILES_WITH_SECRETS: [&str; 2] = ["local.properties", "session.sqlite"];

fn says_secret(name: &Path) -> bool {
    let file = name.file_name().unwrap_or_default().to_string_lossy();
    let file = file.to_lowercase();
    // `.token` is a name with no kind.
    let (stem, kind) = match file.rsplit_once('.') {
        Some((stem, kind)) if !stem.is_empty() => (stem, kind),
        _ => (file.as_str(), ""),
    };
    let last = stem.rsplit(|letter: char| !letter.is_alphanumeric()).next();
    names_a_secret(name)
        || FILES_WITH_SECRETS.contains(&file.as_str())
        || (KEEPS_A_VALUE.contains(&kind) && last.is_some_and(|word| OF_A_SECRET.contains(&word)))
}

/// The files and folders with such a name that the newest commit does not have, whether Git tracks them by now or
/// not: held, they would lie in the repository for the first time. One it has is there already.
fn new_secrets(worktree: &Path) -> Option<BTreeSet<String>> {
    // An untracked file is found by its own name, however deep its folder is new.
    let asked = [
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
    ];
    let files = read(worktree, &asked)?;
    let told = |file: &str| {
        let mut places: Vec<&Path> = Path::new(file).ancestors().collect();
        places.pop();
        let named = places.into_iter().rev().filter(|place| says_secret(place));
        let named = named.map(|place| place.to_string_lossy().into_owned());
        named.collect::<Vec<_>>()
    };
    let mut named: Vec<Vec<String>> = files.split('\0').map(told).collect();
    named.retain(|places| !places.is_empty());
    if named.is_empty() {
        return Some(BTreeSet::new());
    }
    let committed = read(worktree, &["ls-tree", "-r", "-z", "--name-only", "HEAD"])?;
    let committed: HashSet<&str> = committed
        .split('\0')
        .flat_map(|file| Path::new(file).ancestors())
        .filter_map(Path::to_str)
        .collect();
    let first_new = |places: Vec<String>| {
        let mut places = places.into_iter();
        places.find(|place| !committed.contains(place.as_str()))
    };
    Some(named.into_iter().filter_map(first_new).collect())
}

fn ignored_in(worktree: &Path) -> Result<Vec<String>, Stays> {
    // Git lists none that lies below a folder it tracks.
    let own = repositories_inside(worktree, ENTRIES_LOOKED_AT).map_err(|_| Stays::Untold)?;
    if !own.is_empty() {
        let own = own.iter().map(|it| it.display().to_string());
        return Err(Stays::Repositories(some(own.collect())));
    }
    let entries = FilesNow::read(worktree).ok_or(Stays::Untold)?.ignored;
    let (mut files, mut sizes) = (Vec::new(), Vec::new());
    let mut secret: Vec<String> = new_secrets(worktree)
        .ok_or(Stays::Untold)?
        .into_iter()
        .collect();
    for entry in entries {
        let mut size = 0;
        let mut places = vec![PathBuf::from(&entry)];
        while let Some(name) = places.pop() {
            let place = worktree.join(&name);
            // A name that Git and the disk spell apart is not found, and nothing is passed over in silence.
            let found = std::fs::symlink_metadata(&place).map_err(|_| Stays::Untold)?;
            if name.ends_with(OF_THE_FINDER) || (found.is_dir() && is_made_folder(&place)) {
                continue;
            }
            let told = name.to_str().ok_or(Stays::Untold)?.to_string();
            if says_secret(&name) {
                secret.push(told);
            } else if found.is_dir() {
                for inside in std::fs::read_dir(&place).map_err(|_| Stays::Untold)? {
                    places.push(name.join(inside.map_err(|_| Stays::Untold)?.file_name()));
                }
            } else if found.is_file() || found.is_symlink() {
                size += found.len();
                files.push(told);
            }
            if files.len() > MOST_FILES {
                return Err(Stays::TooMuch(some(vec![entry])));
            }
        }
        sizes.push((size, entry));
    }
    if !secret.is_empty() {
        return Err(Stays::Secret(some(secret)));
    }
    if sizes.iter().map(|(size, _)| size).sum::<u64>() > MOST_BYTES {
        let largest = sizes.into_iter().max_by_key(|(size, _)| *size);
        return Err(Stays::TooMuch(some(
            largest.into_iter().map(|(_, entry)| entry).collect(),
        )));
    }
    files.sort();
    Ok(files)
}

fn some(paths: Vec<String>) -> Named {
    let (paths, more) = shortened(paths);
    Named { paths, more }
}

impl From<KeptReason> for Stays {
    fn from(why: KeptReason) -> Self {
        match why {
            KeptReason::Agent => Self::Agent,
            KeptReason::Program => Self::Program,
            KeptReason::Terminal => Self::Terminal,
            KeptReason::HoldsWorktree { paths, more } => Self::HoldsWorktree(Named { paths, more }),
            KeptReason::Secret { paths, more } => Self::Secret(Named { paths, more }),
            KeptReason::Filtered { paths, more } => Self::Filtered(Named { paths, more }),
            _ => Self::Untold,
        }
    }
}

#[cfg(test)]
#[path = "staying_tests.rs"]
mod tests;
