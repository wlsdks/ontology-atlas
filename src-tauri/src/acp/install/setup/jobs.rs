//! The installs in flight, one per agent: a second press joins the first, Stop and the app's exit
//! end it, and the reason of the last one that failed waits for the person to come back. None starts
//! while a removal deletes what one would add.

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};

use crate::acp::install::failure::{InstallError, Reason};
use crate::acp::runtime::AcpInstallProgress;
use crate::child_process::process_key::ProcessKey;

pub(crate) type Outcome = Result<(), InstallError>;

/// Tauri state.
#[derive(Default)]
pub(crate) struct SetupJobs {
    state: Mutex<Jobs>,
    /// A removal ended, or the app closes.
    may_go_on: Condvar,
    /// In memory only: after a restart the plan reads the computer again.
    failures: Mutex<HashMap<String, InstallError>>,
    closing: AtomicBool,
}

#[derive(Default)]
struct Jobs {
    running: HashMap<String, Arc<SetupJob>>,
    removing: bool,
}

/// No install runs or starts until this drops.
#[must_use]
pub(crate) struct NoInstall<'a>(&'a SetupJobs);

impl Drop for NoInstall<'_> {
    fn drop(&mut self) {
        hold(&self.0.state).removing = false;
        self.0.may_go_on.notify_all();
    }
}

#[derive(Default)]
pub(crate) struct SetupJob {
    pub(super) stop: AtomicBool,
    /// The process running now, so Stop can end it.
    process: Mutex<Option<ProcessKey>>,
    /// The last step report, for a screen that comes back between two of them.
    progress: Mutex<Option<AcpInstallProgress>>,
    outcome: Mutex<Option<Outcome>>,
    finished: Condvar,
}

fn hold<T>(slot: &Mutex<T>) -> MutexGuard<'_, T> {
    slot.lock().unwrap_or_else(PoisonError::into_inner)
}

impl SetupJob {
    pub(super) fn wait(&self) -> Outcome {
        let mut slot = hold(&self.outcome);
        loop {
            if let Some(outcome) = slot.as_ref() {
                return outcome.clone();
            }
            slot = self
                .finished
                .wait(slot)
                .unwrap_or_else(PoisonError::into_inner);
        }
    }

    pub(super) fn stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(key) = *hold(&self.process) {
            let _ = crate::acp::session::agent_process::terminate_tree(key);
        }
    }

    pub(super) fn note_progress(&self, progress: AcpInstallProgress) {
        *hold(&self.progress) = Some(progress);
    }

    pub(super) fn last_progress(&self) -> Option<AcpInstallProgress> {
        hold(&self.progress).clone()
    }

    pub(super) fn set_process(&self, key: Option<ProcessKey>) {
        *hold(&self.process) = key;
    }
}

/// The owner's hold on a job. However the run ends, dropping it ends the job.
struct Running<'a> {
    jobs: &'a SetupJobs,
    runtime_id: &'a str,
    job: Arc<SetupJob>,
    outcome: Outcome,
    failure_before: Option<InstallError>,
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        let outcome = std::mem::replace(&mut self.outcome, Ok(()));
        let to_keep = match &outcome {
            Ok(()) => None,
            Err(error) => match error.reason {
                Reason::Stopped => None,
                // Nothing ran, so the reason before still stands.
                Reason::PlanChanged => self.failure_before.take(),
                _ => Some(error.clone()),
            },
        };
        if let Some(failure) = to_keep {
            hold(&self.jobs.failures).insert(self.runtime_id.to_string(), failure);
        }
        hold(&self.jobs.state).running.remove(self.runtime_id);
        *hold(&self.job.outcome) = Some(outcome);
        self.job.finished.notify_all();
    }
}

impl SetupJobs {
    /// Kept with the install it tells of, so a screen that comes back between two reports has one.
    pub(crate) fn note_progress(&self, progress: &AcpInstallProgress) {
        if let Some(job) = progress.install_of().and_then(|id| self.running(id)) {
            job.note_progress(progress.clone());
        }
    }

    pub(super) fn running(&self, runtime_id: &str) -> Option<Arc<SetupJob>> {
        hold(&self.state).running.get(runtime_id).cloned()
    }

    /// Refuses with the runtime of an install in flight: whichever it is, it may be adding the
    /// Node.js a removal would take.
    pub(crate) fn hold_for_removal(&self) -> Result<NoInstall<'_>, String> {
        let mut jobs = self
            .may_go_on
            .wait_while(hold(&self.state), |jobs| jobs.removing)
            .unwrap_or_else(PoisonError::into_inner);
        if let Some(runtime_id) = jobs.running.keys().min() {
            return Err(runtime_id.clone());
        }
        jobs.removing = true;
        Ok(NoInstall(self))
    }

    /// Runs `work` as this agent's one install, or waits for the one in flight and answers as it
    /// does. A removal that deletes goes first; the install is not registered while it waits, so the
    /// removal never waits for it in turn.
    pub(crate) fn run_or_join(
        &self,
        runtime_id: &str,
        work: impl FnOnce(&Arc<SetupJob>) -> Outcome,
    ) -> Outcome {
        let mut jobs = self
            .may_go_on
            .wait_while(hold(&self.state), |jobs| {
                jobs.removing && !self.closing.load(Ordering::SeqCst)
            })
            .unwrap_or_else(PoisonError::into_inner);
        if jobs.removing {
            return Err(Reason::Stopped.into());
        }
        if let Some(job) = jobs.running.get(runtime_id).cloned() {
            drop(jobs);
            return job.wait();
        }
        let job = Arc::new(SetupJob::default());
        job.stop
            .store(self.closing.load(Ordering::SeqCst), Ordering::SeqCst);
        jobs.running
            .insert(runtime_id.to_string(), Arc::clone(&job));
        drop(jobs);
        let mut running = Running {
            jobs: self,
            runtime_id,
            job,
            outcome: Err(InstallError::failed("the install ended without a word")),
            failure_before: hold(&self.failures).remove(runtime_id),
        };
        running.outcome = catch_unwind(AssertUnwindSafe(|| work(&running.job)))
            .unwrap_or_else(|_| Err(InstallError::failed("the install panicked")));
        running.outcome.clone()
    }

    pub(super) fn last_failure(&self, runtime_id: &str) -> Option<InstallError> {
        hold(&self.failures).get(runtime_id).cloned()
    }

    pub(super) fn forget_failure(&self, runtime_id: &str) {
        hold(&self.failures).remove(runtime_id);
    }

    /// The app is exiting: every Install stops, and its run removes what it added.
    pub(crate) fn stop_all(&self) {
        self.closing.store(true, Ordering::SeqCst);
        let jobs = hold(&self.state);
        self.may_go_on.notify_all();
        for job in jobs.running.values() {
            job.stop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "claude-acp";

    fn full() -> InstallError {
        InstallError::new(Reason::DiskFull, "npm error code ENOSPC")
    }

    /// The person who pressed gets an answer, one who joined gets the same, and nothing says
    /// "running" afterwards, which would refuse Remove and every later press.
    #[test]
    fn a_panic_ends_the_job_for_everyone_who_waits() {
        let jobs = SetupJobs::default();
        let (started, on_start) = std::sync::mpsc::channel();
        let (go, wait_to_go) = std::sync::mpsc::channel::<()>();
        std::thread::scope(|scope| {
            let owner = scope.spawn(|| {
                jobs.run_or_join(ID, move |_| {
                    started.send(()).unwrap();
                    wait_to_go.recv().unwrap();
                    panic!("simulated")
                })
            });
            on_start.recv().unwrap();
            let job = jobs.running(ID).unwrap();
            let joined = scope.spawn(move || job.wait());
            go.send(()).unwrap();
            let failed = owner.join().unwrap().unwrap_err();
            assert_eq!(failed.reason, Reason::Failed);
            assert_eq!(joined.join().unwrap(), Err(failed));
        });
        assert!(jobs.running(ID).is_none());
        assert_eq!(jobs.run_or_join(ID, |_| Ok(())), Ok(()));
    }

    #[test]
    fn the_last_failure_waits_until_the_next_run_starts() {
        let jobs = SetupJobs::default();
        assert_eq!(jobs.run_or_join(ID, |_| Err(full())), Err(full()));
        assert_eq!(jobs.last_failure(ID), Some(full()));
        assert_eq!(jobs.last_failure("codex-acp"), None);
        let _ = jobs.run_or_join(ID, |_| Err(Reason::PlanChanged.into()));
        assert_eq!(jobs.last_failure(ID), Some(full()), "nothing ran");
        let during = std::cell::Cell::new(true);
        let _ = jobs.run_or_join(ID, |_| {
            during.set(jobs.last_failure(ID).is_some());
            Err(Reason::Stopped.into())
        });
        assert!(!during.get(), "an old reason stood beside a new run");
        assert_eq!(jobs.last_failure(ID), None, "a Stop is not a failure");
    }

    /// The keychain may hold a removal for two minutes; a quit must not wait for the install behind it.
    #[test]
    fn a_quit_ends_an_install_that_waits_for_a_removal() {
        let jobs = SetupJobs::default();
        let removal = jobs.hold_for_removal().ok().unwrap();
        std::thread::scope(|scope| {
            let (answer, answered) = std::sync::mpsc::channel();
            let jobs = &jobs;
            scope.spawn(move || {
                let _ = answer.send(jobs.run_or_join(ID, |_| Ok(())));
            });
            std::thread::sleep(std::time::Duration::from_millis(100));
            assert!(answered.try_recv().is_err(), "ran during a removal");
            jobs.stop_all();
            let ended = answered.recv_timeout(std::time::Duration::from_secs(10));
            drop(removal);
            assert_eq!(ended, Ok(Err(Reason::Stopped.into())));
        });
        assert_eq!(jobs.last_failure(ID), None);
    }

    #[test]
    fn an_install_that_starts_while_the_app_closes_is_already_stopped() {
        let jobs = SetupJobs::default();
        jobs.stop_all();
        // Told outside the run, which answers a panic of its own as a failed install.
        let told_to_stop = std::cell::Cell::new(false);
        let ran = jobs.run_or_join(ID, |job| {
            told_to_stop.set(job.stop.load(Ordering::SeqCst));
            Ok(())
        });
        assert_eq!((ran, told_to_stop.get()), (Ok(()), true));
    }
}
