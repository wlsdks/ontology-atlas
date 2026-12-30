//! One reading of this computer, joined with what the page asked for.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use atlas_contract::{Budget, Late, Reading, Why};
use git_calls::worktree_places::{MAIN_CHECKOUT_ID, worktree_folders};
use machine_facts::Known;

use crate::this_computer::ThisComputer;

use super::{Asked, LoadAnswer, LoadRead, joined, source_reading};

/// What the page sends with an ask for load.
pub(crate) struct Shown {
    pub(crate) session_pids: Vec<u32>,
    pub(crate) step_starts_ms: Option<HashMap<u32, i64>>,
}

/// The worktrees of the repository at `root`. A folder of no repository is a place of its own, so an
/// agent that works in another one is still told apart from the system's programs.
pub(crate) fn places_of(root: &Path) -> Vec<(PathBuf, String)> {
    let listed = worktree_folders(root);
    if listed.is_empty() {
        return vec![(root.to_path_buf(), MAIN_CHECKOUT_ID.to_string())];
    }
    listed
}

/// What this computer spends, for the sessions `shown` of the granted repository `root`. `None`
/// while load is not switched on. The caller's thread waits, so it is a blocking one.
pub(crate) fn load_shown(
    computer: &ThisComputer,
    root: &Path,
    shown: &Shown,
    budget: &Budget,
) -> Result<Option<LoadAnswer>, Late> {
    if source_reading() == Reading::NO_SOURCE {
        return Ok(Some(LoadAnswer::NoSource));
    }
    let worktrees = places_of(root);
    let Some(told) = computer.running.load(budget)? else {
        return Ok(None);
    };
    let load = match told {
        Known::Yes(load) => load,
        Known::AsOf(_, why) | Known::Unknown(why) => {
            return match why {
                Why::Late => Err(Late),
                Why::NoSource => Ok(Some(LoadAnswer::NoSource)),
                _ => Ok(Some(LoadAnswer::Read(Box::new(LoadRead::failed())))),
            };
        }
    };
    let home = machine_calls::home::home_folder();
    computer.servers_ended().take(&load, home.as_deref());
    let asked = Asked {
        worktrees: &worktrees,
        home: home.as_deref(),
        session_pids: &shown.session_pids,
        step_starts_ms: shown.step_starts_ms.as_ref(),
    };
    Ok(Some(LoadAnswer::Read(Box::new(joined(&load, asked)))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_of_no_repository_is_the_one_place_there_is() {
        let folder = tempfile::tempdir().unwrap();
        assert_eq!(
            places_of(folder.path()),
            vec![(folder.path().to_path_buf(), MAIN_CHECKOUT_ID.to_string())]
        );
    }
}
