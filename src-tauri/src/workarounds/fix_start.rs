//! One press that has a place's cause fixed: the worktree, and the words its agent begins with. A
//! fix whose words cannot be written is not started.

use std::path::{Path, PathBuf};

use act_door::Turns;
use workaround_count::FixStarted;

use super::briefs::{self, FixBrief};
use super::count::{self, Concepts, CountCache};
use super::fix_check::FixVerdicts;
use super::fix_worktree::{self, FixStarts, Made};
use super::turn_told;

/// The checked-out commit holds none of them: they stand only in changes that are not committed.
const NOTHING_TO_FIX: &str = "nothing-to-fix";

/// What a start needs of the app.
pub(super) struct Starter<'app> {
    pub(super) turns: Turns,
    pub(super) starts: &'app FixStarts,
    pub(super) verdicts: &'app FixVerdicts,
    pub(super) counted: &'app CountCache,
    pub(super) fixes_root: PathBuf,
}

impl Starter<'_> {
    pub(super) fn start(
        &self,
        vault_root: &str,
        place_id: &str,
        shape: &str,
    ) -> Result<FixStarted, String> {
        let (vault, repo_root) = crate::git::vault_and_repository(vault_root)?;
        let repo_root = repo_root.ok_or_else(|| fix_worktree::NO_REPOSITORY.to_string())?;
        let concepts = count::concepts_of(vault.open())?;
        let (running, turn) = turn_told(&self.turns, &repo_root)?;
        let made = fix_worktree::make_in(
            &turn,
            self.starts,
            &self.fixes_root,
            &repo_root,
            place_id,
            shape,
        )?;
        drop((running, turn));
        let brief = self.brief_of(&repo_root, &made, &concepts, place_id, shape);
        let filled = brief.and_then(|brief| made.fill().map(|()| brief));
        // Without a turn it stays as a start that stopped, which the list says and offers to delete.
        let (_running, turn) = turn_told(&self.turns, &repo_root)?;
        let brief = filled
            .and_then(|brief| made.finish(&turn).map(|()| brief))
            .inspect_err(|_| made.take_back(&turn))?;
        let started = made.started(brief);
        self.verdicts.forget(&started.fix_id);
        Ok(started)
    }

    fn brief_of(
        &self,
        repo_root: &Path,
        made: &Made<'_>,
        concepts: &Concepts,
        place_id: &str,
        shape: &str,
    ) -> Result<String, String> {
        let commit = made.base_commit();
        let place =
            count::place_in_commit(repo_root, commit, concepts, self.counted, place_id, shape)?
                .ok_or(NOTHING_TO_FIX)?;
        Ok(briefs::fix(&FixBrief {
            place: &place.name,
            folder: &place.folder,
            shape,
            findings: &place.findings,
            worktree: &made.worktree().to_string_lossy(),
            branch: made.branch(),
        }))
    }
}

#[cfg(test)]
mod tests;
