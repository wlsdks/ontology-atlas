//! What the agents of tasks changed, by request, agent, task and ticket, and taking exactly that back:
//! `started-work` knows the tasks, `terminal-host` hears each call before it goes, `agent-steps` keeps what
//! changed and works out the way back, and `work-tickets` says which ticket a piece of work is of.

mod failure;
pub(crate) mod operations;
pub(crate) mod reads;
mod tickets_of;
mod watch;

use std::sync::Arc;

use agent_steps::StepDesk;
use started_work::StartedWork;

/// From now on every agent of a task is heard.
pub(crate) fn watch_from_now_on(work: &StartedWork, desk: &Arc<StepDesk>) {
    watch::WatchesTasks::stand_by(work, desk);
}

pub(crate) fn register(
    catalogue: &mut act_door::CatalogueBuilder,
    work: StartedWork,
    desk: Option<Arc<StepDesk>>,
) {
    operations::register(catalogue, &reads::Reads::of(work, desk));
}
