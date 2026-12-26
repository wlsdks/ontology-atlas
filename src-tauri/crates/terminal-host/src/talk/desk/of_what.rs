use std::path::Path;

use crate::ruled_run::{LetsGo, RuledRun, RuledStart};
use crate::talk::steps::Begins;
use crate::work_folder::WorkFolder;

/// Of which run the hooks report.
pub(crate) struct OfWhat {
    /// The id of its terminal.
    pub(crate) terminal: String,
    pub(crate) work: WorkFolder,
    /// The name of Atlas's own server in this run, if it was handed one.
    pub(crate) atlas_server: Option<String>,
    /// The message Claude Code is started with.
    pub(crate) first_message: Option<String>,
    /// Of a [`RuledRun`](crate::RuledRun) alone, whose opener is told where it never began.
    pub(crate) begins: Option<Begins>,
    pub(crate) lets_go: Option<LetsGo>,
}

impl OfWhat {
    pub(crate) fn ruled(terminal: &str, folder: &Path, run: &RuledRun) -> Self {
        Self {
            terminal: terminal.to_owned(),
            work: WorkFolder::of(folder),
            atlas_server: run.atlas_server.clone(),
            first_message: Some(run.message.clone()),
            begins: Some(match run.start {
                RuledStart::Anew(_) => Begins::Anew,
                RuledStart::GoesOn(_) => Begins::GoesOn,
            }),
            lets_go: run.lets_go.clone(),
        }
    }
}
