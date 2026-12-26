use std::sync::Arc;

use started_work::StartedWork;

use super::panel_run::OfTheApp;
use super::panels::Panels;
use super::talks::HeldTalks;

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(crate) work: StartedWork,
    pub(crate) talks: Arc<HeldTalks>,
    pub(crate) panels: Arc<Panels>,
    pub(crate) app: Arc<OfTheApp>,
}

impl Reads {
    /// The work tells it what every agent says that is opened from here on.
    pub(crate) fn of(work: StartedWork, app: OfTheApp) -> Self {
        let talks = Arc::new(HeldTalks::new());
        work.tell_talks(Arc::<HeldTalks>::clone(&talks));
        Self {
            work,
            talks,
            panels: Arc::default(),
            app: Arc::new(app),
        }
    }

    /// Ends every conversation a panel holds for the fix. `Err` where one may go on.
    pub(crate) fn end_of_fix(&self, fix: &str) -> Result<(), String> {
        let terminals = self.talks.of_fix(fix);
        let ends = |terminal: &String| self.work.end_agent_of_a_panel(terminal);
        // Each is told to end, even after one that did not.
        let still_run = terminals.iter().filter(|terminal| !ends(terminal)).count();
        if still_run == 0 {
            Ok(())
        } else {
            Err("fix-agent-still-runs".to_owned())
        }
    }
}
