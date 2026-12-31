//! What the agents of tasks changed, by request, agent, task and ticket, and taking exactly that back:
//! `started-work` knows the tasks, `terminal-host` hears each call before it goes, `agent-steps` keeps what
//! changed and works out the way back, and `work-tickets` says which ticket a piece of work is of.

mod failure;
pub(crate) mod operations;
pub(crate) mod reads;
mod tickets_of;
mod watch;

use std::path::Path;
use std::sync::Arc;

use agent_steps::{Settings, StepDesk};
use started_work::StartedWork;
use tauri::{AppHandle, Manager, Runtime};

/// The one desk of the app, once its folders are known.
struct Desk(Arc<StepDesk>);

fn desk_of<R: Runtime>(app: &AppHandle<R>) -> Option<Arc<StepDesk>> {
    let desk = app.try_state::<Desk>();
    desk.map(|desk| Arc::clone(&desk.0))
}

/// From now on every agent of a task is heard.
pub(crate) fn watch_from_now_on(app: &AppHandle, settings: Settings) {
    let desk = Arc::new(StepDesk::new(settings));
    watch::WatchesTasks::stand_by(&app.state::<StartedWork>(), &desk);
    app.manage(Desk(desk));
}

pub(crate) fn register<R: Runtime>(app: &AppHandle<R>, catalogue: &mut act_door::CatalogueBuilder) {
    let work = app.state::<StartedWork>().inner().clone();
    operations::register(catalogue, &reads::Reads::of(work, desk_of(app)));
}

/// What is past its days goes, once the app has opened.
pub(crate) fn tidy(app: &AppHandle) {
    if let Some(desk) = desk_of(app) {
        desk.tidy();
    }
}

/// What is kept of a folder that the person took off the list goes, or of all without one.
pub(crate) fn forget(app: &AppHandle, folder: Option<&Path>) -> std::io::Result<()> {
    let Some(desk) = desk_of(app) else {
        return Ok(());
    };
    folder.map_or_else(|| desk.forget_all(), |folder| desk.forget(folder))
}
