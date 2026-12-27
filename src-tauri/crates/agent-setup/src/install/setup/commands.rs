//! The setup's native commands: what Remove would take, and the two installs a press of Agents runs.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use tauri::Manager;

use super::jobs::{SetupJob, SetupJobs};
use super::{Facts, facts, with_programs_here};
use crate::install::answers::AgentPrograms;
use crate::install::child_run::{ChildFailure, Watch, run_to_end};
use crate::install::cli::AgentPackage;
use crate::install::failure::{InstallError, Program, Reason};
use crate::install::node::{NodeProgress, ensure_managed_node};

pub(crate) fn app_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|err| format!("app-data-dir-unavailable:{err}"))
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptSetup {
    facts: Facts,
}

/// Reads this computer as it is now; no agent is started but for its version, and nothing changes.
#[tauri::command(async)]
pub fn acp_setup_plan(app: tauri::AppHandle, runtime_id: String) -> Result<KeptSetup, String> {
    actor_kit::blocking::in_place(|| {
        with_programs_here(&app_data_dir(&app)?, |search| facts(&runtime_id, search))
            .map(|facts| KeptSetup { facts })
            .ok_or_else(|| "unsupported".to_string())
    })
}

/// An install of an agent program, registered as this runtime's job, so the app's exit ends it, and
/// undone when it fails. A press while one of this runtime runs waits for that one instead.
pub(crate) fn install_program(
    app: &tauri::AppHandle,
    runtime_id: &str,
    app_data: &Path,
    npm: Command,
    line: &dyn Fn(&str),
) -> Result<(), InstallError> {
    let jobs = app.try_state::<SetupJobs>().ok_or(Reason::Unsupported)?;
    jobs.run_or_join(runtime_id, |job| {
        let package = AgentPackage::of(runtime_id, app_data).ok_or(Reason::Unsupported)?;
        let program = package.program_path();
        let run = || run_for_job(npm, job, COMMAND_LIMIT, line).map_err(InstallError::npm);
        let programs = AgentPrograms::here(Some(app_data));
        if programs.count(&program) {
            // npm keeps what it had when it cannot replace it.
            return run();
        }
        let unwritable = |err: std::io::Error| InstallError::writing(&program, &err);
        let package = package.begin().map_err(unwritable)?;
        run()?;
        if !programs.starts(&program) {
            return Err(InstallError::from(Reason::DoesNotStart {
                program: Program::Cli,
            }));
        }
        package.finished().map_err(unwritable)?;
        package.keep();
        Ok(())
    })
}

/// Atlas's older Node.js copies go once its new one answers; the app's start asks too, for a copy
/// a program still ran on when the new one arrived.
pub fn delete_replaced_node(app_data: &Path) {
    if let Some(artifact) = &crate::install::node::MANAGED_NODE {
        crate::install::node::older::delete_replaced(app_data, artifact, &|node| {
            AgentPrograms::here(Some(app_data)).starts(node)
        });
    }
}

/// An install of Node.js, as this runtime's job for the same reasons.
pub(crate) fn install_node(
    app: &tauri::AppHandle,
    runtime_id: &str,
    app_data: &Path,
    report: NodeProgress<'_>,
) -> Result<(), InstallError> {
    let jobs = app.try_state::<SetupJobs>().ok_or(Reason::Unsupported)?;
    jobs.run_or_join(runtime_id, |job| {
        let unpack = |command: Command| run_for_job(command, job, COMMAND_LIMIT, &|_| {});
        ensure_managed_node(app_data, &unpack, &job.stop, report)?;
        delete_replaced_node(app_data);
        Ok(())
    })
}

/// npm's install was measured at 30-90 s; past this it is stuck.
const COMMAND_LIMIT: Duration = Duration::from_mins(20);
const POLL: Duration = Duration::from_millis(200);

/// Runs one command of `job` to its end, where the job's stop ends it and everything it started.
fn run_for_job(
    command: Command,
    job: &SetupJob,
    limit: Duration,
    line: &dyn Fn(&str),
) -> Result<(), ChildFailure> {
    let outcome = run_to_end(
        command,
        &Watch {
            limit,
            every: POLL,
            stop: &job.stop,
            on_start: &|key| job.set_process(Some(key)),
            on_line: line,
        },
    );
    job.set_process(None);
    outcome
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::time::Instant;

    fn shell(script: &str) -> Command {
        let mut command = Command::new("/bin/sh");
        machine_calls::no_console::hide_console(&mut command)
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
        let failed = run_for_job(
            shell("printf 'caf\\351\\n' >&2; echo 'npm error code E404' >&2; exit 1"),
            &job,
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
        let outcome = run_for_job(
            shell(
                "head -c 400000 /dev/zero; printf 'x\\377\\n' >&2; head -c 400000 /dev/zero | tr '\\0' 'y' >&2",
            ),
            &job,
            Duration::from_secs(20),
            &|_| {},
        );
        assert_eq!(outcome, Ok(()));
        assert!(started.elapsed() < Duration::from_secs(20));
    }

    #[test]
    fn stop_ends_the_command_and_answers_stopped() {
        let job = SetupJob::default();
        let outcome = std::thread::scope(|scope| {
            scope.spawn(|| {
                std::thread::sleep(Duration::from_millis(300));
                job.stop();
            });
            run_for_job(shell("sleep 30"), &job, Duration::from_secs(60), &|_| {})
        });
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
        machine_calls::no_console::hide_console(&mut command)
            .args(["-NoProfile", "-NonInteractive", "-Command", &install])
            .stdin(std::process::Stdio::null());
        let job = SetupJob::default();
        let (outcome, ran) = std::thread::scope(|scope| {
            let person = scope.spawn(|| {
                let ran = wait_for(&running, Duration::from_secs(20));
                job.stop();
                ran
            });
            let outcome = run_for_job(command, &job, Duration::from_secs(60), &|_| {});
            (outcome, person.join().unwrap())
        });
        let ended_at = Instant::now();

        assert!(ran, "the grandchild never ran, so the test proves nothing");
        assert_eq!(outcome, Err(ChildFailure::Stopped));
        std::thread::sleep(Duration::from_secs(6).saturating_sub(ended_at.elapsed()));
        assert!(
            !late.exists(),
            "a program the install started outlived its Stop"
        );
    }
}
