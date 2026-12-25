//! What Cargo builds left in the worktrees of the open repository: how much of it could go, and a press
//! that clears it. Offered on macOS alone. `docs/specs/2026-12-25-build-output.md` holds the rule.
//!
//! - `find` looks for the folders and repeats every check of the rule. It runs three times for a folder
//!   that goes: for the offer, right before its turn, and once more with Cargo's locks held.
//! - `clearing` clears one folder, and says how a whole press ended once its last folder is let go.
//! - `measuring` reads what a press would give back, behind what a person waits for.

mod clearing;
mod computer;
mod find;
mod measuring;
#[cfg(test)]
pub(crate) mod tests;
mod told;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use atlas_contract::{ByteSize, Moment};
use tauri::{AppHandle, Manager, Runtime};

pub(super) use clearing::Folder;
use computer::Computer;
use measuring::GivenUp;
pub(super) use told::{
    BuildOutputClearing, BuildOutputFigure, BuildOutputRead, BuildOutputStep, ClearEnding,
    ClearPhase, ClearedExtent, ClearedFolder, ClearingStep, FolderNotCleared, LastBuildOutputClear,
    WhyNotOffered,
};

/// How long freed space may take to show on the disk.
const SETTLES_FOR: Duration = Duration::from_secs(30);

/// The app's one owner of build output.
#[derive(Clone)]
pub(crate) struct BuildOutput(Arc<Shared>);

struct Shared {
    /// `None` where clearing is not offered.
    computer: Option<Arc<dyn Computer>>,
    settles_for: Duration,
    is_quitting: AtomicBool,
    /// Held while a figure is read, so that one is read at a time.
    reads_one: Mutex<()>,
    now: Mutex<Now>,
}

/// What the page is told, and what goes on.
#[derive(Default)]
struct Now {
    repositories: HashMap<PathBuf, OfRepository>,
    asked_at: Option<Instant>,
    measuring: Option<(PathBuf, GivenUp)>,
    /// How many presses began. One that began later takes `clearing` over from the one before.
    presses: u64,
    clearing: Option<BuildOutputClearing>,
}

#[derive(Clone, Copy, Default)]
struct OfRepository {
    figure: Option<BuildOutputFigure>,
    last_clear: Option<LastBuildOutputClear>,
}

impl BuildOutput {
    pub(super) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        if app.try_state::<Self>().is_none() {
            app.manage(Self::on(computer::this_computer(), SETTLES_FOR));
        }
        app.state::<Self>().inner().clone()
    }

    fn on(computer: Option<Arc<dyn Computer>>, settles_for: Duration) -> Self {
        Self(Arc::new(Shared {
            computer,
            settles_for,
            is_quitting: AtomicBool::new(false),
            reads_one: Mutex::default(),
            now: Mutex::default(),
        }))
    }

    /// `root` is a repository the person granted.
    pub(super) fn read(&self, root: &Path, reads_figure: bool) -> BuildOutputRead {
        let not_offered = |why| BuildOutputRead::NotOffered { why };
        let Some(computer) = &self.0.computer else {
            return not_offered(WhyNotOffered::System);
        };
        let volume = match computer.volume(root) {
            Ok(volume) if volume.is_local_apfs => volume,
            Ok(_) => return not_offered(WhyNotOffered::Volume),
            Err(_) => return not_offered(WhyNotOffered::Unread),
        };
        self.now().asked_at = Some(Instant::now());
        if reads_figure {
            self.measure(root);
        }
        let now = self.now();
        let told = now.repositories.get(root).copied().unwrap_or_default();
        BuildOutputRead::Offered {
            disk_bytes: ByteSize::of(volume.total),
            free_bytes: ByteSize::of(volume.free),
            figure: told.figure,
            is_measuring: now.measuring.as_ref().is_some_and(|(of, _)| of == root),
            clearing: now.clearing,
            last_clear: told.last_clear,
        }
    }

    /// Ends a clear after the folder that goes now.
    pub(super) fn stop(&self) {
        if let Some(clearing) = &mut self.now().clearing
            && clearing.phase == ClearPhase::Clearing
        {
            clearing.phase = ClearPhase::Stopping;
        }
    }

    fn phase(&self) -> Option<ClearPhase> {
        self.now().clearing.map(|clearing| clearing.phase)
    }

    fn is_quitting(&self) -> bool {
        self.0.is_quitting.load(Ordering::Relaxed)
    }

    fn now(&self) -> MutexGuard<'_, Now> {
        self.0.now.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// From here on nothing more is deleted or read: a delete under way ends before its next file.
pub(crate) fn stop_on_exit<R: Runtime>(app: &AppHandle<R>) {
    if let Some(build_output) = app.try_state::<BuildOutput>() {
        build_output.0.is_quitting.store(true, Ordering::Relaxed);
    }
}

fn this_moment() -> Moment {
    let now = confined_files::epoch_milliseconds(SystemTime::now());
    Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999")
}
