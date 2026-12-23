//! What an install does to this computer: the downloads, the commands and the questions, each
//! ended by the job's Stop.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::Manager;

use super::jobs::SetupJob;
use super::run::Effects;
use crate::acp::install::adapter::{self, AdapterFetches, CacheCheck, FetchPlan};
use crate::acp::install::answers::AgentPrograms;
use crate::acp::install::child_run::{ChildFailure, Watch, run_to_end};
use crate::acp::install::disk::{Volume, volume};
use crate::acp::install::failure::{InstallError, Reason};
use crate::acp::install::node;

pub(super) struct AppEffects {
    pub app: tauri::AppHandle,
    pub job: Arc<SetupJob>,
    pub home: Option<PathBuf>,
    pub programs: AgentPrograms,
}

/// npm's install was measured at 30-90 s; past this it is stuck.
const COMMAND_LIMIT: Duration = Duration::from_mins(20);
const POLL: Duration = Duration::from_millis(200);

impl Effects for AppEffects {
    fn volume(&self, at: &Path) -> Option<Volume> {
        volume(at)
    }

    fn download(
        &self,
        url: &str,
        to: &Path,
        total: u64,
        stop: &AtomicBool,
        received: &dyn Fn(u64),
    ) -> Result<(), InstallError> {
        let report = |_: &'static str, bytes: Option<u64>, _: Option<u64>| {
            if let Some(bytes) = bytes {
                received(bytes);
            }
        };
        node::download_with_progress(url, to, total, node::DOWNLOAD_LIMIT, stop, &report)
    }

    fn run(
        &self,
        command: Command,
        stop: &AtomicBool,
        line: &dyn Fn(&str),
    ) -> Result<(), ChildFailure> {
        run_command(command, &self.job, stop, COMMAND_LIMIT, line)
    }

    fn fetch_connector(&self, plan: FetchPlan, stop: &AtomicBool) -> Result<(), InstallError> {
        let fetches = self
            .app
            .try_state::<AdapterFetches>()
            .ok_or(Reason::Unsupported)?
            .inner()
            .clone();
        let recorder = fetches.clone();
        let job = Arc::clone(&self.job);
        let launch = plan.launch.clone();
        let runtime_id = plan.runtime_id.clone();
        let outcome = fetches.ensure_until(
            Some(stop),
            &runtime_id,
            || {
                CacheCheck::from_preflight(&crate::acp::launch::npx_cache::preflight_npx_cache(
                    &launch,
                    self.home.as_deref(),
                ))
            },
            move || {
                let on_start = |key| {
                    recorder.record_process(&plan.runtime_id, key);
                    job.set_process(Some(key));
                    // Stop pressed before the process was known had nothing to end.
                    if job.stop.load(Ordering::SeqCst) {
                        job.stop();
                    }
                };
                let outcome = adapter::run_fetch(&plan, &on_start, &|_| {});
                job.set_process(None);
                outcome
            },
        );
        if stop.load(Ordering::SeqCst) {
            return Err(Reason::Stopped.into());
        }
        outcome.map(|_| ())
    }

    fn starts(&self, program: &Path) -> bool {
        self.programs.starts(program)
    }
}

/// Runs one command of `job` to its end, where Stop ends it and everything it started.
pub(super) fn run_command(
    command: Command,
    job: &SetupJob,
    stop: &AtomicBool,
    limit: Duration,
    line: &dyn Fn(&str),
) -> Result<(), ChildFailure> {
    let outcome = run_to_end(
        command,
        &Watch {
            limit,
            every: POLL,
            stop: Some(stop),
            on_start: &|key| job.set_process(Some(key)),
            on_line: line,
            on_look: &|| {},
        },
    );
    job.set_process(None);
    outcome
}

/// [`run_command`] with the job's own Stop and an install's limit, for the check's installs.
pub(super) fn run_for_job(
    command: Command,
    job: &SetupJob,
    line: &dyn Fn(&str),
) -> Result<(), ChildFailure> {
    run_command(command, job, &job.stop, COMMAND_LIMIT, line)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::time::Instant;

    fn shell(script: &str) -> Command {
        let mut command = Command::new("/bin/sh");
        crate::child_process::no_console::hide_console(&mut command)
            .arg("-c")
            .arg(script)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        command
    }

    /// A line that is not UTF-8 (npm in a Windows code page) keeps the error stream read: the
    /// reason printed after it reaches the failure.
    #[test]
    fn a_line_that_is_not_utf8_never_ends_the_reading() {
        let job = SetupJob::default();
        let failed = run_command(
            shell("printf 'caf\\351\\n' >&2; echo 'npm error code E404' >&2; exit 1"),
            &job,
            &AtomicBool::new(false),
            Duration::from_secs(60),
            &|_| {},
        );
        assert_eq!(
            failed,
            Err(ChildFailure::Exited(vec![
                "caf\u{fffd}".to_string(),
                "npm error code E404".to_string()
            ]))
        );
    }

    /// Output on the standard stream, which nobody reads, never fills a pipe and holds npm: the
    /// install ends when npm does, not at the time limit.
    #[test]
    fn output_nobody_reads_never_holds_the_install() {
        let job = SetupJob::default();
        let started = Instant::now();
        let outcome = run_command(
            shell(
                "head -c 400000 /dev/zero; printf 'x\\377\\n' >&2; head -c 400000 /dev/zero | tr '\\0' 'y' >&2",
            ),
            &job,
            &AtomicBool::new(false),
            Duration::from_secs(20),
            &|_| {},
        );
        assert_eq!(outcome, Ok(()));
        assert!(started.elapsed() < Duration::from_secs(20));
    }

    #[test]
    fn stop_ends_the_command_and_answers_stopped() {
        let job = SetupJob::default();
        let stop = Arc::new(AtomicBool::new(false));
        let pressed = Arc::clone(&stop);
        let person = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            pressed.store(true, Ordering::SeqCst);
        });
        let outcome = run_command(
            shell("sleep 30"),
            &job,
            &stop,
            Duration::from_secs(60),
            &|_| {},
        );
        person.join().unwrap();
        assert_eq!(outcome, Err(ChildFailure::Stopped));
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use super::*;
    use std::time::Instant;

    fn wait_for(path: &Path, within: Duration) -> bool {
        let deadline = Instant::now() + within;
        while Instant::now() < deadline && !path.exists() {
            std::thread::sleep(Duration::from_millis(50));
        }
        path.exists()
    }

    /// Stop ends what npm started, not npm alone: the stand-in starts a program that marks once it
    /// runs and again four seconds later unless it was ended, then waits.
    #[test]
    fn on_windows_stop_ends_the_whole_tree_of_an_install() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let running = folder.path().join("running");
        let late = folder.path().join("late");
        let grandchild = format!(
            "Set-Content -LiteralPath ''{}'' -Value up; Start-Sleep -Seconds 4; \
             Set-Content -LiteralPath ''{}'' -Value late",
            running.display(),
            late.display()
        );
        let install = format!(
            "Start-Process -WindowStyle Hidden -FilePath powershell \
             -ArgumentList '-NoProfile','-NonInteractive','-Command','{grandchild}'; \
             Start-Sleep -Seconds 60"
        );
        let mut command = Command::new("powershell");
        crate::child_process::no_console::hide_console(&mut command)
            .args(["-NoProfile", "-NonInteractive", "-Command", &install])
            .stdin(std::process::Stdio::null());
        let job = SetupJob::default();
        let stop = Arc::new(AtomicBool::new(false));
        let pressed = Arc::clone(&stop);
        let person = std::thread::spawn(move || {
            let ran = wait_for(&running, Duration::from_secs(20));
            pressed.store(true, Ordering::SeqCst);
            ran
        });

        let outcome = run_command(command, &job, &stop, Duration::from_secs(60), &|_| {});
        let ended_at = Instant::now();

        assert!(
            person.join().unwrap(),
            "the grandchild never ran, so the test proves nothing"
        );
        assert_eq!(outcome, Err(ChildFailure::Stopped));
        std::thread::sleep(Duration::from_secs(6).saturating_sub(ended_at.elapsed()));
        assert!(
            !late.exists(),
            "a program the install started outlived its Stop"
        );
    }
}
