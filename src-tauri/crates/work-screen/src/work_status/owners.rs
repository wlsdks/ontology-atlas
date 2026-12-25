use act_door::CatalogueBuilder;
use agents_at_work::running::Running;
use build_output_clearing::build_output::BuildOutput;
#[cfg(all(unix, any(test, feature = "test-hooks")))]
use computer_load::process_signal::Stops;
use computer_load::this_computer::ThisComputer;
use tauri::{AppHandle, Runtime};
use worktree_cleanup::cleaning::Cleaning;

use super::operations;

/// What the operations of each part work on.
#[derive(Clone)]
pub struct Owners {
    running: Running,
    computer: ThisComputer,
    cleaning: Cleaning,
    build_output: BuildOutput,
}

impl Owners {
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        let running = Running::of(app);
        Self {
            computer: ThisComputer::beside(running.clone()),
            cleaning: Cleaning::of(app, running.clone()),
            build_output: BuildOutput::of(app),
            running,
        }
    }

    /// With what a stop of a dev server works on.
    #[cfg(all(unix, any(test, feature = "test-hooks")))]
    #[must_use]
    pub fn stopping_on(self, stops: Stops) -> Self {
        Self {
            computer: self.computer.stopping_on(stops),
            ..self
        }
    }
}

/// Every operation of the Work screen, behind the one door of `catalogue`.
pub fn register(catalogue: &mut CatalogueBuilder, owners: &Owners) {
    operations::register(catalogue, &owners.running);
    session_reading::operations::register(catalogue, &owners.running);
    worktree_files::operations::register(catalogue, &owners.running);
    computer_load::operations::register(catalogue, &owners.computer);
    worktree_cleanup::operations::register(catalogue, &owners.cleaning);
    build_output_clearing::operations::register(catalogue, &owners.build_output);
}
