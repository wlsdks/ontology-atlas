//! The dev servers a question may be asked about, each under a number that is never given twice in
//! an app run, so a yes reaches the process its question named or none.

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use machine_facts::TABLE_KEPT_FOR;

use super::ports::ServerStopOffer;
use crate::work_status::process_signal::StopTarget;

const MAX_OFFERS: usize = 256;
const OFFER_LIFE: Duration = Duration::from_mins(10);

struct Held {
    id: u64,
    root: PathBuf,
    target: StopTarget,
    offered_at: Instant,
}

#[derive(Default)]
pub(crate) struct Offers {
    last_id: u64,
    held: Vec<Held>,
    /// The number of the last ask about each repository, to tell whether another followed one.
    last_asks: HashMap<PathBuf, u64>,
    asks: u64,
}

/// The app's one set of offers; a clone is the same set. Those of a repository leave memory with
/// the reading they were made from, once nobody asks about it.
#[derive(Clone, Default)]
pub(crate) struct HeldOffers(Arc<Mutex<Offers>>);

impl HeldOffers {
    pub(crate) fn lock(&self) -> MutexGuard<'_, Offers> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The offers of `root` are kept from now for as long as a reading of load is.
    pub(crate) fn keep_for(&self, root: &Path) {
        let ask = self.lock().asked_about(root);
        let (offers, root) = (self.clone(), root.to_path_buf());
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(TABLE_KEPT_FOR).await;
            offers.lock().let_go(&root, ask);
        });
    }
}

impl Offers {
    /// The number for `target` in `root`: the one it already has while every fact of it is the
    /// same, else a new one, for which the offer made longest ago leaves a full table. O(offers).
    pub(super) fn offer(
        &mut self,
        root: &Path,
        target: StopTarget,
        now: Instant,
    ) -> ServerStopOffer {
        self.held
            .retain(|held| now.saturating_duration_since(held.offered_at) < OFFER_LIFE);
        let known = self
            .held
            .iter()
            .position(|held| held.root == root && held.target == target);
        let id = if let Some(at) = known {
            self.held.remove(at).id
        } else {
            if self.held.len() == MAX_OFFERS {
                self.held.remove(0);
            }
            self.last_id += 1;
            self.last_id
        };
        // Pushed last, so the table stays in the order the offers were last made.
        self.held.push(Held {
            id,
            root: root.to_path_buf(),
            target,
            offered_at: now,
        });
        ServerStopOffer { id }
    }

    #[cfg_attr(
        not(any(test, target_os = "macos")),
        expect(dead_code, reason = "only macOS offers a stop")
    )]
    pub(crate) fn find(&self, root: &Path, id: u64, now: Instant) -> Option<StopTarget> {
        self.held
            .iter()
            .find(|held| held.id == id && held.root == root)
            .filter(|held| now.saturating_duration_since(held.offered_at) < OFFER_LIFE)
            .map(|held| held.target.clone())
    }

    /// Tells the number of this ask about `root`.
    fn asked_about(&mut self, root: &Path) -> u64 {
        self.asks += 1;
        self.last_asks.insert(root.to_path_buf(), self.asks);
        self.asks
    }

    /// Drops the offers of `root` unless another ask about it followed `ask`.
    fn let_go(&mut self, root: &Path, ask: u64) {
        if self.last_asks.get(root) == Some(&ask) {
            self.last_asks.remove(root);
            self.held.retain(|held| held.root != root);
        }
    }

    #[cfg(test)]
    pub(crate) fn is_empty(&self) -> bool {
        self.held.is_empty() && self.last_asks.is_empty()
    }

    /// Drops every offer; the next number still follows the last one given.
    pub(crate) fn clear(&mut self) {
        self.held.clear();
        self.last_asks.clear();
    }
}
