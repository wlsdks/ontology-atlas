//! One press that has a place's cause fixed: the worktree, and the words its agent begins with. A
//! fix whose words cannot be written is not started.

use std::path::{Path, PathBuf};

use act_door::{Claim, Turns};
use atlas_contract::FailureCode;
use workaround_count::FixStarted;

use super::briefs::{self, CommandsHere, FixBrief, Install};
use super::count::{self, Concepts, CountCache};
use super::fix_check::FixVerdicts;
use super::fix_worktree::{self, FixStarts};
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
        let (vault, repo_root) = git_calls::repo::vault_and_repository(vault_root)?;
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
        let fix = Task {
            repo_root: &repo_root,
            commit: made.base_commit(),
            place_id,
            shape,
            worktree: made.worktree(),
            branch: made.branch(),
        };
        let brief = fix.told_by(briefs::fix, &concepts, self.counted);
        let filled = brief.and_then(|brief| {
            // Only of what is new: others change the repository while the files are written.
            let turn = self.turns.wait([Claim::file(made.worktree())]);
            let turn = turn.map_err(|refused| refused.code().to_string())?;
            made.fill(&turn).map(|()| brief)
        });
        // Without a turn it stays as a start that stopped, which the list says and offers to delete.
        let (_running, turn) = turn_told(&self.turns, &repo_root)?;
        let brief = filled
            .and_then(|brief| made.finish(&turn).map(|()| brief))
            .inspect_err(|_| made.take_back(&turn))?;
        let started = made.started(brief);
        self.verdicts.forget(&started.fix_id);
        Ok(started)
    }
}

/// One press with nobody else there, for tests of what hears its words.
#[cfg(any(test, feature = "test-hooks"))]
pub fn pressed_in(
    starts: &FixStarts,
    fixes_root: PathBuf,
    vault_root: &str,
    place_id: &str,
    shape: &str,
) -> Result<FixStarted, String> {
    let starter = Starter {
        turns: Turns::shared_with_nobody(),
        starts,
        verdicts: &FixVerdicts::default(),
        counted: &CountCache::default(),
        fixes_root,
    };
    starter.start(vault_root, place_id, shape)
}

/// The task of a fix that stands already, for a conversation that knows nothing of it.
pub(super) fn task_again(
    starts: &FixStarts,
    counted: &CountCache,
    fixes_root: &Path,
    vault_root: &str,
    fix_id: &str,
) -> Result<String, String> {
    let (vault, repo_root) = git_calls::repo::vault_and_repository(vault_root)?;
    let fix = fix_worktree::located(starts, fixes_root, fix_id)?;
    if repo_root.as_ref() != Some(&fix.repo_root) {
        return Err(fix_worktree::NO_REPOSITORY.to_string());
    }
    let task = Task {
        repo_root: &fix.repo_root,
        commit: &fix.base_commit,
        place_id: &fix.place_id,
        shape: &fix.shape,
        worktree: &fix.worktree,
        branch: &fix.branch,
    };
    task.told_by(
        briefs::fix_again,
        &count::concepts_of(vault.open())?,
        counted,
    )
}

/// What a fix is to end: the workarounds of one shape its commit holds in one place.
struct Task<'fix> {
    repo_root: &'fix Path,
    commit: &'fix str,
    place_id: &'fix str,
    shape: &'fix str,
    worktree: &'fix Path,
    branch: &'fix str,
}

impl Task<'_> {
    fn told_by(
        &self,
        words: fn(&FixBrief<'_>) -> String,
        concepts: &Concepts,
        counted: &CountCache,
    ) -> Result<String, String> {
        let &Self {
            repo_root,
            commit,
            place_id,
            shape,
            worktree,
            branch,
        } = self;
        let place = count::place_in_commit(repo_root, commit, concepts, counted, place_id, shape)?
            .ok_or(NOTHING_TO_FIX)?;
        Ok(words(&FixBrief {
            place: &place.name,
            folder: &place.folder,
            shape,
            findings: &place.findings,
            worktree: &worktree.to_string_lossy(),
            branch,
            install: Install::of(worktree),
            commands: CommandsHere::PROVEN,
        }))
    }
}

#[cfg(test)]
mod tests;
