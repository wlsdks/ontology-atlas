//! The files and folders a person can name in a message to an agent, found by what they typed so far.
//! Names only: no file is opened.

mod listed;
mod ranked;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use actor_kit::{Known, Lane, Pace};
use atlas_contract::{Budget, Late};
use tokio::runtime::Handle;

use listed::{GIT_LISTS_WITHIN, NamesBelow};

/// The most names one answer holds.
pub const NAMES_SHOWN: usize = 50;
const PACE: Pace = Pace {
    // Whoever types one name after the other waits for Git once.
    shared_for: Duration::from_secs(20),
    deadline: GIT_LISTS_WITHIN.saturating_add(Duration::from_secs(1)),
    first_rest: Duration::from_secs(1),
    longest_rest: Duration::from_secs(8),
    kept_for: Duration::from_secs(30),
};
/// What fits nothing may have been made a moment ago, so it is looked for anew this often.
const MISSED_AGAIN_AFTER: Duration = Duration::from_secs(2);

struct OfFolder {
    folder: PathBuf,
    names: Arc<Lane<Vec<String>>>,
    looked_anew: Instant,
}

/// The names below the folder that somebody asked about last.
pub struct NamedFiles {
    on: Handle,
    last: Mutex<Option<OfFolder>>,
}

impl NamedFiles {
    /// Nothing is read until somebody asks.
    pub fn read_on(on: &Handle) -> Self {
        Self {
            on: on.clone(),
            last: Mutex::default(),
        }
    }

    /// Those below `folder` that fit `typed`, the best first; the name of a folder ends with `/`. For nothing
    /// typed, or a folder with its `/`, what stands right in that folder. None where they cannot be read. It
    /// waits, so it is asked where that is allowed.
    pub fn that_fit(
        &self,
        folder: &Path,
        typed: &str,
        budget: &Budget,
    ) -> Result<Vec<String>, Late> {
        self.that_fit_at(Instant::now(), folder, typed, budget)
    }

    fn that_fit_at(
        &self,
        now: Instant,
        folder: &Path,
        typed: &str,
        budget: &Budget,
    ) -> Result<Vec<String>, Late> {
        let names = self.names_below(folder, now);
        let found = in_order(&self.on.block_on(names.ask(budget.left()?)), folder, typed);
        if !found.is_empty() || !self.may_look_anew(folder, now) {
            return Ok(found);
        }
        let anew = self.on.block_on(names.ask_anew(budget.left()?));
        Ok(in_order(&anew, folder, typed))
    }

    fn names_below(&self, folder: &Path, now: Instant) -> Arc<Lane<Vec<String>>> {
        let mut last = self.last.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(last) = last.as_ref().filter(|last| last.folder == folder) {
            return Arc::clone(&last.names);
        }
        let below = folder.to_owned();
        let names = Arc::new(Lane::start(&self.on, PACE, move || {
            NamesBelow(below.clone())
        }));
        *last = Some(OfFolder {
            folder: folder.to_owned(),
            names: Arc::clone(&names),
            looked_anew: now,
        });
        names
    }

    fn may_look_anew(&self, folder: &Path, now: Instant) -> bool {
        let mut last = self.last.lock().unwrap_or_else(PoisonError::into_inner);
        let last = last.as_mut().filter(|last| last.folder == folder);
        let due = last
            .filter(|last| now.saturating_duration_since(last.looked_anew) >= MISSED_AGAIN_AFTER);
        due.map(|due| due.looked_anew = now).is_some()
    }
}

fn in_order(names: &Known<Arc<Vec<String>>>, folder: &Path, typed: &str) -> Vec<String> {
    let (Known::Yes(names) | Known::AsOf(names, _)) = names else {
        return Vec::new();
    };
    // One that Git tracks may be deleted by now.
    ranked::best(names, typed)
        .filter(|name| folder.join(name).symlink_metadata().is_ok())
        .take(NAMES_SHOWN)
        .map(str::to_owned)
        .collect()
}
