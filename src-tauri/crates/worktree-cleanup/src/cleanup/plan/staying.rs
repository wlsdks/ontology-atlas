//! Why the folder of one worktree stays while a person clears it away on purpose, with its changes held
//! elsewhere (`docs/features/work-status.md`). Unlike the one-press cleanup it asks nothing of the
//! base branch, and the folder may lie outside the repository.

use std::path::Path;

use super::{
    Census, Guard, IGNORED_CHECK_CAP, OperationInProgress, is_in_a_made_folder, normalize,
    shortened, submodules,
};
use crate::cleanup::holders;
use crate::operations::{FetchState, KeptReason};

/// Finder writes one into any folder it shows.
const OF_THE_FINDER: &str = ".DS_Store";
/// A file Git ignores that is longer is taken for one the main checkout does not have.
const LONGEST_COMPARED: u64 = 16 * 1024 * 1024;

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
    /// Git ignores these and their names say that they hold a secret.
    Secret(Named),
    /// Git ignores these, and the main checkout does not have the same.
    OnlyHere(Named),
    /// Only the repository's own settings name the program that writes these.
    Filtered(Named),
    /// It is the project's own folder, or Git lists no worktree there.
    NoWorktree,
    /// Git or the disk did not say, or there is more than Atlas looks through.
    Untold,
}

/// What goes with the folder and does not come back with it: what Git ignores, without what a package
/// manager or a build makes again.
pub fn what_goes(folder: &Path) -> Result<Named, Stays> {
    let holders = holders();
    // Without a fetch the base is as last seen, and nothing here is judged by it.
    let census = Census::read(folder, holders, FetchState::Failed).map_err(|_| Stays::Untold)?;
    let census = census.without(Guard::Uncommitted).without(Guard::Files);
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
        .or_else(|| census.held(&path))
        .or_else(|| census.filtered(head))
    {
        return Err(why.into());
    }
    let own = submodules(&path).ok_or(Stays::Untold)?;
    if !own.is_empty() || git_dir.join("modules").exists() {
        return Err(Stays::Submodule);
    }
    let ignored = census.files(&path, &[])?;
    if ignored.len() > IGNORED_CHECK_CAP {
        return Err(Stays::OnlyHere(some(ignored)));
    }
    let made_again = |name: &String| {
        let name = Path::new(name);
        name.ends_with(OF_THE_FINDER)
            || name.ends_with("node_modules")
            || is_in_a_made_folder(&path, &name.join(OF_THE_FINDER))
    };
    let of_a_person: Vec<String> = ignored.into_iter().filter(|it| !made_again(it)).collect();
    let only_here: Vec<String> = of_a_person
        .iter()
        .filter(|name| !census.main_has(&path, name))
        .cloned()
        .collect();
    if only_here.is_empty() {
        Ok(some(of_a_person))
    } else {
        Err(Stays::OnlyHere(some(only_here)))
    }
}

impl Census {
    /// Whether the main checkout has at `name` what the worktree has there: a file with the same bytes,
    /// or a folder that is ignored there too, as a build writes in each.
    fn main_has(&self, worktree: &Path, name: &str) -> bool {
        let (own, other) = (worktree.join(name), self.main.join(name));
        let (Ok(here), Ok(there)) = (
            std::fs::symlink_metadata(&own),
            std::fs::symlink_metadata(&other),
        ) else {
            return false;
        };
        if here.is_dir() && there.is_dir() {
            let asked = ["check-ignore", "--quiet", "--", name];
            return super::read(&self.main, &asked).is_some();
        }
        if here.is_symlink() && there.is_symlink() {
            let leads = |path: &Path| std::fs::read_link(path).ok();
            return leads(&own).is_some() && leads(&own) == leads(&other);
        }
        here.is_file()
            && there.is_file()
            && here.len() == there.len()
            && here.len() <= LONGEST_COMPARED
            && std::fs::read(&own).is_ok_and(|own| std::fs::read(&other).is_ok_and(|it| it == own))
    }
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
            KeptReason::Files { paths, more } => Self::OnlyHere(Named { paths, more }),
            KeptReason::Filtered { paths, more } => Self::Filtered(Named { paths, more }),
            _ => Self::Untold,
        }
    }
}

#[cfg(test)]
#[path = "staying_tests.rs"]
mod tests;
