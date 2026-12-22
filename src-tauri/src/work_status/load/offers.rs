//! The dev servers a question may be asked about, each under a number that is never given twice in
//! an app run, so a yes reaches the process its question named or none.

#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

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

    pub(crate) fn find(&self, root: &Path, id: u64, now: Instant) -> Option<StopTarget> {
        self.held
            .iter()
            .find(|held| held.id == id && held.root == root)
            .filter(|held| now.saturating_duration_since(held.offered_at) < OFFER_LIFE)
            .map(|held| held.target.clone())
    }

    /// Drops every offer; the next number still follows the last one given.
    pub(super) fn clear(&mut self) {
        self.held.clear();
    }
}
