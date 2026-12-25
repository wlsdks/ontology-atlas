//! One reading of this computer, joined with what the page asked for.

use std::collections::HashMap;
use std::path::Path;

use agents_at_work::running::{Running, of_atlas};
use atlas_contract::{Budget, Late, Reading, Why};
use git_calls::worktree_places::worktree_folders;
use machine_facts::Known;

use super::{Asked, LoadAnswer, LoadRead, joined, source_reading};

/// What the page sends with an ask for load.
pub(crate) struct Shown {
    pub(crate) session_pids: Vec<u32>,
    pub(crate) step_starts_ms: Option<HashMap<u32, i64>>,
}

/// What this computer spends, for the sessions `shown` of the granted repository `root`. `None`
/// while load is not switched on. The caller's thread waits, so it is a blocking one.
pub(crate) fn load_shown(
    running: &Running,
    root: &Path,
    shown: &Shown,
    budget: &Budget,
) -> Result<Option<LoadAnswer>, Late> {
    if source_reading() == Reading::NO_SOURCE {
        return Ok(Some(LoadAnswer::NoSource));
    }
    let worktrees = worktree_folders(root);
    let agent_pids = running.agent_pids();
    // Read after `agent_pids`, so a session that ends between the two is in one of them.
    let ended = running.ended_lately();
    let Some(told) = running.load(budget)? else {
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
    let asked = Asked {
        worktrees: &worktrees,
        home: home.as_deref(),
        acp_pids: &of_atlas(&load.table, &agent_pids, &ended),
        session_pids: &shown.session_pids,
        step_starts_ms: shown.step_starts_ms.as_ref(),
    };
    Ok(Some(LoadAnswer::Read(Box::new(joined(&load, asked)))))
}
