use std::collections::BTreeMap;
use std::convert::Infallible;
use std::path::PathBuf;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Moment, Operation, Subject, wire};

use crate::activity::stamps::stamp_with_unfinished;
use crate::file_pulse::counts::WorktreePulse;
use crate::file_pulse::now_ms;
use agents_at_work::running::Running;
use agents_at_work::worktrees_listed::worktree_at;
use git_calls::worktree_places::worktree_folders;
use granted_vault::AskedVault;

/// How long after a file changed its worktree still counts as one that changes: an agent thinks and
/// runs a test between two edits.
const CHANGING_FOR_MS: i64 = 120_000;

/// Spawns no process but the pulse's `git check-ignore`. The Git screen reads the changed files again
/// only when this moved, or on its beat. `None` outside a repository.
pub(crate) struct WorkStatusOpenWorktree;

#[wire(input)]
pub(crate) struct WorkStatusOpenWorktreeInput {
    pub(crate) vault_path: AskedVault,
}

/// A worktree's id, as the list of worktrees and the agents' read give it.
#[wire(output)]
pub(crate) struct ChangingWorktreeId(String);

#[wire(output)]
pub(crate) struct OpenWorktree {
    /// Moves with a commit, a switch, a staged change, a push, and a merge or a rebase that stops.
    pub(crate) stamp: String,
    /// Every changed file after this is told; `None` while the person has the pulse off and where
    /// the system has none.
    pub(crate) watched_since_at: Option<Moment>,
    pub(crate) last_change_at: Option<Moment>,
    /// The worktrees of the repository, this one too, where a file changed in the last two minutes.
    /// Empty also where nothing watches: it never says that nobody works.
    pub(crate) changing_worktree_ids: Vec<ChangingWorktreeId>,
}

impl Operation for WorkStatusOpenWorktree {
    const NAME: &'static str = "work_status_open_worktree";
    const SUMMARY: &'static str =
        "Whether anything changed in the worktree the open folder stands in, without reading it, and in which worktrees of the repository files change now.";
}

impl Fetch for WorkStatusOpenWorktree {
    const DEADLINE: Duration = Duration::from_secs(15);
    type Input = WorkStatusOpenWorktreeInput;
    type Output = Option<OpenWorktree>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusOpenWorktreeInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<WorkStatusOpenWorktree> for Running {
    fn fetch(
        &self,
        input: WorkStatusOpenWorktreeInput,
        budget: &Budget,
    ) -> Result<Option<OpenWorktree>, Halt<Infallible>> {
        let vault = input.vault_path.granted().ok();
        let Some(top) =
            vault.and_then(|vault| git_calls::repo::top_without_git(&vault.into_path()))
        else {
            return Ok(None);
        };
        let listed = worktree_folders(&top);
        let Some(id) = worktree_at(&top, &listed) else {
            return Ok(None);
        };
        let Some(stamp) = stamp_with_unfinished(&top, &id) else {
            return Ok(None);
        };
        let pulses = pulses(listed, budget);
        let pulse = pulses.get(&id);
        Ok(Some(OpenWorktree {
            stamp,
            watched_since_at: pulse
                .and_then(|pulse| Moment::at_epoch_ms(pulse.watched_since_ms?)),
            last_change_at: pulse.and_then(|pulse| Moment::at_epoch_ms(pulse.last_change_at_ms?)),
            changing_worktree_ids: changing(&pulses, now_ms()),
        }))
    }
}

/// Every worktree of the repository, so Git can show in which ones work goes on.
#[cfg(target_os = "macos")]
fn pulses(listed: Vec<(PathBuf, String)>, budget: &Budget) -> BTreeMap<String, WorktreePulse> {
    use crate::file_pulse::{git_checks, pulse_read};
    let every: Vec<String> = listed.iter().map(|(_, id)| id.clone()).collect();
    let open_file_limit = machine_calls::open_files::soft_open_file_limit();
    pulse_read(listed, &every, open_file_limit, git_checks(budget))
        .map_or_default(|read| read.worktrees)
}

#[cfg(not(target_os = "macos"))]
fn pulses(_: Vec<(PathBuf, String)>, _: &Budget) -> BTreeMap<String, WorktreePulse> {
    BTreeMap::new()
}

/// The worktrees whose last counted change is less than `CHANGING_FOR_MS` old. O(worktrees).
fn changing(pulses: &BTreeMap<String, WorktreePulse>, now_ms: i64) -> Vec<ChangingWorktreeId> {
    pulses
        .iter()
        .filter(|(_, pulse)| {
            pulse
                .last_change_at_ms
                .is_some_and(|at_ms| now_ms - at_ms < CHANGING_FOR_MS)
        })
        .map(|(id, _)| ChangingWorktreeId(id.clone()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_worktree_is_changing_for_two_minutes_after_its_last_counted_change() {
        let pulse = |last_change_at_ms| WorktreePulse {
            watched_since_ms: Some(0),
            last_change_at_ms,
            steps: Vec::new(),
        };
        let now_ms = 1_700_000_000_000;
        let pulses = BTreeMap::from([
            ("now".to_string(), pulse(Some(now_ms))),
            ("late".to_string(), pulse(Some(now_ms - 119_999))),
            ("over".to_string(), pulse(Some(now_ms - 120_000))),
            ("never".to_string(), pulse(None)),
        ]);
        let changing: Vec<String> = changing(&pulses, now_ms)
            .into_iter()
            .map(|ChangingWorktreeId(id)| id)
            .collect();
        assert_eq!(changing, ["late", "now"]);
    }
}
