use std::path::Path;
use std::sync::{Arc, Mutex};
use std::{fs, io};

use started_work::StartedWork;

use super::checks_of_tasks::ChecksOfTasks;
use super::codex_models::ModelsOfTasks;
use super::panel_run::OfTheApp;
use super::panels::{LinesFor, PanelTalk, Panels, RunKind};
use super::talks::{HeldTalks, OfTasks};
use super::unseen::{Ceilings, Pages};

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(crate) work: StartedWork,
    pub(crate) talks: Arc<HeldTalks>,
    pub(crate) panels: Arc<Panels>,
    pub(crate) app: Arc<OfTheApp>,
    pub(crate) brings_back: Arc<Mutex<()>>,
    pub(crate) ceilings: Ceilings,
    pub(crate) pages: Pages,
}

impl Reads {
    /// The work tells it what every agent says that is opened from here on.
    pub(crate) fn of(work: StartedWork, app: OfTheApp) -> Self {
        let talks = Arc::new(HeldTalks::new());
        let app = Arc::new(app);
        ChecksOfTasks::stand_by(&work);
        let asked = Arc::clone(&app);
        ModelsOfTasks::stand_by(&work, move |folder| (asked.codex_models)(folder));
        work.tell_talks(Arc::new(OfTasks {
            talks: Arc::clone(&talks),
            app: Arc::clone(&app),
        }));
        Self {
            work,
            talks,
            panels: Arc::default(),
            app,
            brings_back: Arc::default(),
            ceilings: Ceilings::default(),
            pages: Pages::default(),
        }
    }

    pub(crate) fn remembers(&self, talk: &Arc<PanelTalk>) -> Arc<PanelTalk> {
        self.panels
            .remember(talk, |terminal| self.talks.holds(terminal))
    }

    /// Ends the agent of each conversation in a panel whose folder, or the code connected to it, was taken off the
    /// list. Nothing waits for it: each was refused every step since.
    pub(crate) fn end_off_the_list(&self) {
        let talks = self.panels.all();
        for talk in talks.iter().filter(|talk| talk.has_lost_its_folder()) {
            if let Some(terminal) = talk.terminal() {
                self.end_as_its_folder_left(&terminal);
            }
        }
    }

    pub(super) fn end_as_its_folder_left(&self, terminal: &str) {
        self.talks.lost_its_folder(terminal);
        self.work.end_unseen(terminal, |has_ended| {
            if !has_ended {
                log::warn!("an agent whose folder left the list could not be ended");
            }
        });
    }

    /// Ends every conversation a panel holds for the fix, whose lines go with it. `Err` where one may go on.
    pub(crate) fn end_of_fix(&self, fix: &str) -> Result<(), String> {
        let terminals = self.talks.of_fix(fix);
        let ends = |terminal: &String| self.work.end_agent_of_a_panel(terminal);
        // Each is told to end, even after one that did not.
        let still_run = terminals.iter().filter(|terminal| !ends(terminal)).count();
        if still_run == 0 {
            self.panels.forget_fix(fix);
            let run = RunKind::OnAFix(fix.to_owned());
            let lines = (self.app.lines)(&run, Path::new(""), LinesFor::Reading);
            match lines.map_or(Ok(()), fs::remove_dir_all) {
                Err(why) if why.kind() != io::ErrorKind::NotFound => {
                    Err(format!("fix-conversations-stay: {why}"))
                }
                _ => Ok(()),
            }
        } else {
            Err("fix-agent-still-runs".to_owned())
        }
    }
}
