use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Moment, Operation, Subject, wire};

use git_calls::worktree_places::worktree_folders;
use granted_vault::AskedVault;
use crate::work_status::activity::stamps::stamp_with_unfinished;
use crate::work_status::agent_sessions::worktree_at;
use crate::work_status::running::Running;

/// Spawns no process but the pulse's `git check-ignore`. The Git screen reads the changed files again
/// only when this moved, or on its beat. `None` outside a repository.
pub(crate) struct WorkStatusOpenWorktree;

#[wire(input)]
pub(crate) struct WorkStatusOpenWorktreeInput {
    pub(crate) vault_path: AskedVault,
}

#[wire(output)]
pub(crate) struct OpenWorktree {
    /// Moves with a commit, a switch, a staged change, a push, and a merge or a rebase that stops.
    pub(crate) stamp: String,
    /// Every changed file after this is told; `None` while the person has the pulse off and where
    /// the system has none.
    pub(crate) watched_since_at: Option<Moment>,
    pub(crate) last_change_at: Option<Moment>,
}

impl Operation for WorkStatusOpenWorktree {
    const NAME: &'static str = "work_status_open_worktree";
    const SUMMARY: &'static str =
        "Whether anything changed in the worktree the open folder stands in, without reading it.";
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
        let Some(top) = vault.and_then(|vault| git_calls::repo::top_without_git(&vault.into_path()))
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
        let pulse = pulse_of(listed, &id, budget);
        Ok(Some(OpenWorktree {
            stamp,
            watched_since_at: pulse
                .as_ref()
                .and_then(|pulse| Moment::at_epoch_ms(pulse.watched_since_ms?)),
            last_change_at: pulse.and_then(|pulse| Moment::at_epoch_ms(pulse.last_change_at_ms?)),
        }))
    }
}

#[cfg(target_os = "macos")]
fn pulse_of(
    listed: Vec<(std::path::PathBuf, String)>,
    id: &str,
    budget: &Budget,
) -> Option<crate::work_status::file_pulse::counts::WorktreePulse> {
    use crate::work_status::file_pulse::{git_checks, pulse_of};
    let open_file_limit = machine_calls::open_files::soft_open_file_limit();
    pulse_of(listed, id, open_file_limit, git_checks(budget))
}

#[cfg(not(target_os = "macos"))]
fn pulse_of(
    _: Vec<(std::path::PathBuf, String)>,
    _: &str,
    _: &Budget,
) -> Option<crate::work_status::file_pulse::counts::WorktreePulse> {
    None
}
