//! How many sessions wait in each repository the person chose, for Atlas's own page. It counts what Needs
//! you lists while it is open: a session of a repository, in a window or terminal, that waits now.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use control_tower::{Doing, Row, Standing as RowStanding};
use tauri::AppHandle;
use tower_watch::Standing;

use super::Asking;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct WaitsHere {
    /// The checkouts of this repository, and the folders the person chose in it.
    pub(crate) folders: Vec<PathBuf>,
    /// Those that no question Atlas heard is of.
    pub(crate) sessions: u32,
    /// The tasks whose question Atlas heard, which it tells the page by itself.
    pub(crate) tasks: BTreeSet<String>,
}

/// Atlas's own page, told who waits after each change of it alone.
pub(super) struct PageHears {
    tells: fn(&AppHandle, Vec<WaitsHere>),
    told: Vec<WaitsHere>,
}

impl PageHears {
    pub(super) fn by(tells: fn(&AppHandle, Vec<WaitsHere>)) -> Self {
        Self {
            tells,
            told: vec![],
        }
    }

    pub(super) fn hears(&mut self, app: &AppHandle, standing: &Standing, asking: &Asking) {
        let now = waits_here(standing, asking);
        if now != self.told {
            (self.tells)(app, now.clone());
            self.told = now;
        }
    }
}

/// One for each repository, also where nobody waits: a folder belongs to the deepest that holds it, which
/// takes knowing them all. O(folders + sessions × (sessions + questions)).
fn waits_here(standing: &Standing, asking: &Asking) -> Vec<WaitsHere> {
    if standing.not_asked.is_some() {
        return vec![];
    }
    let repositories = standing.projects.repositories().into_iter();
    let mut repositories: BTreeMap<PathBuf, WaitsHere> = repositories
        .map(|(key, folders)| {
            let folders = folders.into_iter().map(Path::to_path_buf).collect();
            let nobody = WaitsHere {
                folders,
                ..WaitsHere::default()
            };
            (PathBuf::from(key), nobody)
        })
        .collect();
    let rows = standing.answer.projects.iter().flat_map(|one| &one.rows);
    for row in rows.filter(|row| waits(row) && !asking.answered.contains(&row.agent)) {
        let at = standing.whereabouts(row);
        let Some(here) = at.and_then(|at| repositories.get_mut(&at.repository)) else {
            continue;
        };
        match task_of(row, asking) {
            Some(task) => {
                here.tasks.insert(task.to_owned());
            }
            None => here.sessions += 1,
        }
    }
    repositories.into_values().collect()
}

fn waits(row: &Row) -> bool {
    row.standing == RowStanding::Now
        && !row.is_in_background
        && matches!(row.doing, Doing::WaitsForLeave | Doing::WaitsForAnswer)
}

/// The task that asks through this session right now.
fn task_of<'a>(row: &Row, asking: &'a Asking) -> Option<&'a str> {
    let is_of_it = |terminal: &String| asking.sessions.get(terminal) == Some(&row.agent);
    let mut requests = asking.requests.iter();
    let request = requests.find(|one| is_of_it(&one.terminal))?;
    Some(&request.task.id)
}

#[cfg(test)]
#[path = "waits_here_tests.rs"]
mod tests;
