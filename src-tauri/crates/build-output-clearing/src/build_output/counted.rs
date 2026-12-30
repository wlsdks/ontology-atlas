//! What a finished reading counted as clearable, kept in memory under the reading's name. A person's press
//! names the reading whose amount they saw, and takes nothing that is not in it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use build_output::{Candidate, Step, clearable};

use super::find::Place;
use super::{BuildOutput, OfRepository, ReadingId};

/// Of the readings with worktrees, and as many of those without: a page may draw the worktrees of one beside
/// the sum of a later one, and be pressed as the next one arrives.
const KEPT_OF_A_KIND: usize = 2;

/// Which folder a path led to when it was read. One made anew under the same name is another.
pub(super) type FolderIdentity = (u64, u64);

pub(super) struct Counted {
    pub(super) id: ReadingId,
    pub(super) has_worktrees: bool,
    /// What each folder would return, by the step and the profile folder.
    folders: HashMap<(Step, PathBuf), (FolderIdentity, u64)>,
}

impl Counted {
    pub(super) fn new(id: ReadingId, has_worktrees: bool) -> Self {
        Self {
            id,
            has_worktrees,
            folders: HashMap::new(),
        }
    }

    /// Takes what a clear at `now` would take of `candidates`, each identified as it was before it was read.
    pub(super) fn add(
        &mut self,
        candidates: &[Candidate],
        identities: &HashMap<PathBuf, FolderIdentity>,
        now: SystemTime,
    ) {
        for step in [Step::Incremental, Step::WholeProfile] {
            for clear in clearable(step, candidates, now) {
                let profile = &clear.candidate.profile;
                if let Some(identity) = identities.get(profile) {
                    let folder = (step, profile.clone());
                    self.folders.insert(folder, (*identity, clear.returned));
                }
            }
        }
    }

    /// Whether the folder that stands at `place` now was counted for `step`.
    pub(super) fn holds(&self, place: &Place, step: Step) -> bool {
        let counted = self.folders.get(&(step, place.profile.clone()));
        counted.is_some_and(|(identity, _)| place.identity() == Some(*identity))
    }

    /// Whether `returned` is at most a tenth more than was counted, so that a whole press is too. Copies that
    /// went elsewhere and a small build leave a folder a little larger.
    pub(super) fn allows(&self, place: &Place, step: Step, returned: u64) -> bool {
        let counted = self.folders.get(&(step, place.profile.clone()));
        counted.is_some_and(|(_, counted)| returned <= counted.saturating_add(counted / 10))
    }
}

impl OfRepository {
    /// The oldest of its kind goes for it.
    pub(super) fn keep(&mut self, counted: Counted) {
        let is_of_its_kind = |one: &Arc<Counted>| one.has_worktrees == counted.has_worktrees;
        if self
            .counted
            .iter()
            .filter(|one| is_of_its_kind(one))
            .count()
            >= KEPT_OF_A_KIND
            && let Some(oldest) = self.counted.iter().position(is_of_its_kind)
        {
            self.counted.remove(oldest);
        }
        self.counted.push(Arc::new(counted));
    }
}

impl BuildOutput {
    /// `None` for a reading of another repository, of an earlier Atlas, or one that newer ones displaced.
    pub(super) fn counted_by(&self, repository: &Path, reading_id: &str) -> Option<Arc<Counted>> {
        let now = self.now();
        let mut kept = now.repositories.get(repository)?.counted.iter();
        kept.find(|one| one.id.0 == reading_id).cloned()
    }
}
