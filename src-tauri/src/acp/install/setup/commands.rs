//! The setup's native commands: the plan the card and sheet draw, Install, Stop and Remove. Install
//! runs only on the person's press, and only the plan whose lines the sheet showed: a request whose
//! lines differ from the plan built now is refused with `plan-changed`, and the sheet draws again.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::{Duration, Instant};

use tauri::Manager;

use super::run::{Effects, Progress, run_plan};
use super::{Facts, Plan, StepKind, StepSize};
use crate::acp;
use crate::acp::install::adapter::{self, AdapterFetches, CacheCheck, FetchPlan};
use crate::acp::session::agent_process::read_bounded_line;
use crate::child_process::process_key::ProcessKey;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StepView {
    kind: StepKind,
    version: Option<String>,
    size: Option<StepSize>,
    /// Exactly what Install runs for this step, one line per action.
    commands: Vec<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlanView {
    runtime_id: String,
    facts: Facts,
    steps: Vec<StepView>,
    download_bytes: Option<u64>,
    disk_bytes: Option<u64>,
    /// An Install for this runtime is in flight; a new press joins it.
    running: bool,
}

pub(crate) fn plan_view(plan: &Plan, running: bool) -> PlanView {
    PlanView {
        runtime_id: plan.runtime_id.clone(),
        facts: plan.facts,
        steps: plan
            .steps
            .iter()
            .map(|step| StepView {
                kind: step.kind,
                version: step.version.clone(),
                size: step.size,
                commands: step.lines(),
            })
            .collect(),
        download_bytes: plan.download_bytes(),
        disk_bytes: plan.disk_bytes(),
        running,
    }
}

/// One Install in flight per runtime: a second press, from another window too, waits on it.
#[derive(Default)]
pub(crate) struct SetupJobs {
    jobs: Mutex<HashMap<String, Arc<SetupJob>>>,
}

#[derive(Default)]
pub(crate) struct SetupJob {
    stop: AtomicBool,
    /// The process running now, so Stop can end it.
    process: Mutex<Option<ProcessKey>>,
    outcome: Mutex<Option<Result<(), String>>>,
    finished: Condvar,
}

impl SetupJob {
    fn wait(&self) -> Result<(), String> {
        let mut slot = self.outcome.lock().unwrap_or_else(PoisonError::into_inner);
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

    fn stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(key) = *self.process.lock().unwrap_or_else(PoisonError::into_inner) {
            let _ = acp::session::agent_process::terminate_tree(key);
        }
    }
}

impl SetupJobs {
    fn running(&self, runtime_id: &str) -> Option<Arc<SetupJob>> {
        self.jobs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(runtime_id)
            .cloned()
    }

    /// Registers a new job, or hands back the one another press registered first.
    fn claim(&self, runtime_id: &str) -> (Arc<SetupJob>, bool) {
        let mut jobs = self.jobs.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(job) = jobs.get(runtime_id) {
            return (Arc::clone(job), false);
        }
        let job = Arc::new(SetupJob::default());
        jobs.insert(runtime_id.to_string(), Arc::clone(&job));
        (job, true)
    }

    fn finish(&self, runtime_id: &str, job: &Arc<SetupJob>, outcome: Result<(), String>) {
        self.jobs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(runtime_id);
        *job.outcome.lock().unwrap_or_else(PoisonError::into_inner) = Some(outcome);
        job.finished.notify_all();
    }

    /// The app is exiting: every Install stops, and its run removes what it added.
    pub(crate) fn stop_all(&self) {
        for job in self
            .jobs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .values()
        {
            job.stop();
        }
    }
}

fn home_dir() -> Option<PathBuf> {
    crate::home::home_folder()
}

fn plan_for(app: &tauri::AppHandle, runtime_id: &str) -> Result<Plan, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("app-data-dir-unavailable:{err}"))?;
    let (is_executable, list_dir, read_text, _) = acp::detection::login_probe::real_probe();
    let skip_login = |_: &str, _: &Path, _: &[&str], _: &str| None;
    let probe = acp::detection::command_lookup::FsProbe {
        is_executable: &is_executable,
        list_dir: &list_dir,
        read_text: &read_text,
        login_ok: &skip_login,
    };
    let home = home_dir();
    // The same question detection asks: the app's folder gets what a session start gives it,
    // then that folder is asked whether it is signed in.
    let signed_in = |cli: &Path, path_env: &str| {
        acp::isolation::prepare_isolated_config(
            runtime_id,
            &app_data,
            home.as_deref(),
            Some(cli),
            path_env,
        )
        .is_ok_and(|folder| {
            acp::isolation::probe_isolated_logged_out(cli, &folder, path_env) == Some(false)
        })
    };
    super::plan(&super::Inputs {
        runtime_id,
        home: home.as_deref(),
        path_env: std::env::var_os("PATH").as_deref(),
        app_data: &app_data,
        probe: &probe,
        signed_in: &signed_in,
        node_artifact: acp::install::node::MANAGED_NODE,
    })
}

/// Reads only, apart from preparing the app's agent folder as detection does.
#[tauri::command(async)]
pub(crate) fn acp_setup_plan(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<PlanView, String> {
    crate::blocking::in_place(|| {
        let running = app
            .try_state::<SetupJobs>()
            .is_some_and(|jobs| jobs.running(&runtime_id).is_some());
        plan_for(&app, &runtime_id).map(|plan| plan_view(&plan, running))
    })
}

/// Only on the Install press, with the lines the sheet showed. Waits until the run ends; a closed
/// dock does not end it.
#[tauri::command(async)]
pub(crate) fn acp_setup_run(
    app: tauri::AppHandle,
    runtime_id: String,
    shown: Vec<String>,
) -> Result<(), String> {
    crate::blocking::in_place(|| {
        let jobs = app.try_state::<SetupJobs>().ok_or("unsupported")?;
        if let Some(job) = jobs.running(&runtime_id) {
            return job.wait();
        }
        let plan = plan_for(&app, &runtime_id)?;
        if plan.shown() != shown {
            return Err("plan-changed".to_string());
        }
        let (job, owner) = jobs.claim(&runtime_id);
        if !owner {
            return job.wait();
        }
        let effects = AppEffects {
            app: app.clone(),
            job: Arc::clone(&job),
            home: home_dir(),
        };
        let report = |progress: Progress| {
            acp::runtime::emit_setup_progress(&app, &runtime_id, progress.stage, Some(&progress));
        };
        let outcome = run_plan(&plan, &effects, &job.stop, &report);
        acp::runtime::emit_setup_progress(
            &app,
            &runtime_id,
            if outcome.is_ok() { "done" } else { "failed" },
            None,
        );
        jobs.finish(&runtime_id, &job, outcome.clone());
        outcome
    })
}

/// Ends the Install in flight; its run then removes what it added.
#[tauri::command]
pub(crate) fn acp_setup_stop(app: tauri::AppHandle, runtime_id: String) {
    if let Some(job) = app
        .try_state::<SetupJobs>()
        .and_then(|jobs| jobs.running(&runtime_id))
    {
        job.stop();
    }
}

/// Ends a sign-in still waiting on the browser, so "Open the sign-in page again" can start a new one.
#[tauri::command]
pub(crate) fn acp_setup_stop_sign_in() {
    acp::isolation::stop_sign_in();
}

/// Deletes what Atlas installed and the app folder's sign-in, never a program the person
/// installed. Refused while an Install runs.
#[tauri::command(async)]
pub(crate) fn acp_setup_remove(app: tauri::AppHandle, runtime_id: String) -> Result<(), String> {
    crate::blocking::in_place(|| {
        if app
            .try_state::<SetupJobs>()
            .is_some_and(|jobs| jobs.running(&runtime_id).is_some())
        {
            return Err("running".to_string());
        }
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|err| format!("app-data-dir-unavailable:{err}"))?;
        super::remove::remove_setup(&runtime_id, &app_data)
    })
}

/// Doctor's install of an agent program, run as Install runs its commands: with the time limit,
/// and registered as this runtime's job, so the existing Stop (`acp_setup_stop`) and quit end it.
/// A press while an Install of this runtime runs waits for that one instead.
pub(crate) fn run_doctor_install(
    app: &tauri::AppHandle,
    runtime_id: &str,
    command: Command,
    line: &dyn Fn(&str),
) -> Result<(), String> {
    let jobs = app.try_state::<SetupJobs>().ok_or("unsupported")?;
    let (job, owner) = jobs.claim(runtime_id);
    if !owner {
        return job.wait();
    }
    let outcome = run_install_command(command, &job, &job.stop, COMMAND_DEADLINE, line);
    jobs.finish(runtime_id, &job, outcome.clone());
    outcome
}

struct AppEffects {
    app: tauri::AppHandle,
    job: Arc<SetupJob>,
    home: Option<PathBuf>,
}

/// npm's install was measured at 30-90 s; past this it is stuck.
const COMMAND_DEADLINE: Duration = Duration::from_mins(20);
const POLL: Duration = Duration::from_millis(200);
/// A longer error line is skipped whole rather than held in memory.
const MAX_ERROR_LINE_BYTES: usize = 4096;

impl Effects for AppEffects {
    fn online(&self, hosts: &[&str]) -> bool {
        use std::net::ToSocketAddrs;
        hosts.iter().any(|host| {
            (*host, 443)
                .to_socket_addrs()
                .is_ok_and(|mut addresses| addresses.next().is_some())
        })
    }

    fn free_space(&self, at: &Path) -> Option<u64> {
        #[cfg(unix)]
        {
            let stat = rustix::fs::statvfs(at).ok()?;
            Some(stat.f_bavail.saturating_mul(stat.f_frsize))
        }
        #[cfg(windows)]
        {
            crate::system_calls::windows::free_disk_space(at).ok()
        }
    }

    fn download(
        &self,
        url: &str,
        to: &Path,
        total: u64,
        stop: &AtomicBool,
        received: &dyn Fn(u64),
    ) -> Result<(), String> {
        let report = |stage: &'static str, bytes: Option<u64>, _: Option<u64>| {
            if stage == "downloading"
                && let Some(bytes) = bytes
            {
                received(bytes);
            }
        };
        acp::install::node::download_with_progress(
            url,
            to,
            total,
            Duration::from_mins(11),
            stop,
            &report,
        )
    }

    fn run(&self, command: Command, stop: &AtomicBool, line: &dyn Fn(&str)) -> Result<(), String> {
        run_install_command(command, &self.job, stop, COMMAND_DEADLINE, line)
    }

    fn fetch_connector(&self, plan: FetchPlan, stop: &AtomicBool) -> Result<(), String> {
        let fetches = self
            .app
            .try_state::<AdapterFetches>()
            .ok_or("unsupported")?
            .inner()
            .clone();
        let recorder = fetches.clone();
        let job = Arc::clone(&self.job);
        let launch = plan.launch.clone();
        let home = self.home.clone();
        let runtime_id = plan.runtime_id.clone();
        let outcome = fetches.ensure(
            &runtime_id,
            || {
                CacheCheck::from_preflight(&acp::launch::npx_cache::preflight_npx_cache(
                    &launch,
                    home.as_deref(),
                ))
            },
            move || {
                let id = plan.runtime_id.clone();
                let on_spawn = |key| {
                    recorder.record_process(&id, key);
                    *job.process.lock().unwrap_or_else(PoisonError::into_inner) = Some(key);
                };
                adapter::run_fetch(&plan, &on_spawn, &|_| {})
            },
        );
        if stop.load(Ordering::SeqCst) {
            return Err("stopped".to_string());
        }
        outcome.map(|_| ())
    }
}

/// Runs one install command to its end, started where Stop ends npm and everything npm started
/// (`agent_process::start`), with Stop and `deadline`, its error stream passed on line by line and
/// the last lines kept for the failure.
fn run_install_command(
    mut command: Command,
    job: &SetupJob,
    stop: &AtomicBool,
    deadline: Duration,
    line: &dyn Fn(&str),
) -> Result<(), String> {
    // Nobody reads the standard stream: piped, npm's own output would fill it and hold npm.
    command
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped());
    let (mut child, key) = acp::session::agent_process::start(&mut command)
        .map_err(|err| format!("install-failed:{err}"))?;
    *job.process.lock().unwrap_or_else(PoisonError::into_inner) = Some(key);
    let lines = Arc::new(Mutex::new(Vec::<String>::new()));
    let (sender, receiver) = std::sync::mpsc::channel::<String>();
    let pump = child.stderr.take().map(|pipe| {
        let lines = Arc::clone(&lines);
        std::thread::spawn(move || {
            // Bytes, made text with a replacement where they are not UTF-8: a code-page line must
            // not end the reading, or the pipe fills and npm waits on it.
            let mut reader = std::io::BufReader::new(pipe);
            loop {
                let text = match read_bounded_line(&mut reader, MAX_ERROR_LINE_BYTES) {
                    Ok(Some(bytes)) => String::from_utf8_lossy(&bytes).trim().to_string(),
                    Err(err) if err.kind() == std::io::ErrorKind::InvalidData => continue,
                    Ok(None) | Err(_) => break,
                };
                if text.is_empty() {
                    continue;
                }
                let mut kept = lines.lock().unwrap_or_else(PoisonError::into_inner);
                if kept.len() == 50 {
                    kept.remove(0);
                }
                kept.push(text.clone());
                let _ = sender.send(text);
            }
        })
    });
    let started = Instant::now();
    let status = loop {
        while let Ok(text) = receiver.try_recv() {
            line(&text);
        }
        match acp::session::agent_process::try_wait_tree(&mut child, key) {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => {}
            Err(err) => break Err(format!("install-failed:{err}")),
        }
        if stop.load(Ordering::SeqCst) || started.elapsed() > deadline {
            let _ = acp::session::agent_process::end_tree(&mut child, key);
            break Err(if stop.load(Ordering::SeqCst) {
                "stopped".to_string()
            } else {
                "install-failed:timed out".to_string()
            });
        }
        std::thread::sleep(POLL);
    };
    *job.process.lock().unwrap_or_else(PoisonError::into_inner) = None;
    if let Some(handle) = pump {
        crate::child_process::join_reader(&handle);
    }
    let status = status?;
    if status.success() {
        return Ok(());
    }
    let kept = lines.lock().unwrap_or_else(PoisonError::into_inner);
    Err(format!("install-failed:{}", adapter::failure_line(&kept)))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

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
        let failed = run_install_command(
            shell("printf 'caf\\351\\n' >&2; echo 'npm error code E404' >&2; exit 1"),
            &job,
            &AtomicBool::new(false),
            Duration::from_secs(60),
            &|_| {},
        );
        assert_eq!(
            failed,
            Err("install-failed:npm error code E404".to_string())
        );
    }

    /// Output on the standard stream, which nobody reads, never fills a pipe and holds npm: the
    /// install ends when npm does, not at the time limit.
    #[test]
    fn output_nobody_reads_never_holds_the_install() {
        let job = SetupJob::default();
        let started = Instant::now();
        let outcome = run_install_command(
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

    /// npm crashes while a script it started runs on: the script ends with it, and the install
    /// answers now, not when the script lets go of the error stream it was given.
    #[test]
    fn an_install_that_is_killed_ends_what_it_started_and_answers() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let script = folder.path().join("script");
        let started = Instant::now();
        let failed = run_install_command(
            shell(&format!(
                "sleep 30 & echo $! > '{}'; echo 'npm error code KILLED' >&2; kill -KILL $$",
                script.display()
            )),
            &SetupJob::default(),
            &AtomicBool::new(false),
            Duration::from_secs(60),
            &|_| {},
        );
        assert!(started.elapsed() < Duration::from_secs(20), "it waited");
        assert_eq!(
            failed,
            Err("install-failed:npm error code KILLED".to_string())
        );
        let pid = std::fs::read_to_string(&script).expect("the script started");
        let pid = pid.trim().parse().expect("a pid");
        let ended = Instant::now();
        while crate::child_process::signal::process_is_signallable(pid) {
            assert!(ended.elapsed() < Duration::from_secs(5), "{pid} runs on");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// A script of npm's starts a program that leaves npm's group with the error stream in hand, so
    /// nothing ends it: the install answers without it, with what npm said.
    #[test]
    fn a_program_that_left_npm_with_its_error_stream_does_not_hold_the_install() {
        let left = crate::acp::test_support::LeftProgram::new();
        let started = Instant::now();
        let failed = run_install_command(
            shell(&format!(
                "{}; echo 'npm error code LEFT' >&2; exit 1",
                left.script()
            )),
            &SetupJob::default(),
            &AtomicBool::new(false),
            Duration::from_secs(60),
            &|_| {},
        );
        assert!(started.elapsed() < Duration::from_secs(15), "it waited");
        assert_eq!(
            failed,
            Err("install-failed:npm error code LEFT".to_string())
        );
        assert!(left.runs(), "the program was not the one that held it");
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
        let outcome = run_install_command(
            shell("sleep 30"),
            &job,
            &stop,
            Duration::from_secs(60),
            &|_| {},
        );
        person.join().unwrap();
        assert_eq!(outcome, Err("stopped".to_string()));
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use super::*;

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

        let outcome = run_install_command(command, &job, &stop, Duration::from_secs(60), &|_| {});
        let ended_at = Instant::now();

        assert!(
            person.join().unwrap(),
            "the grandchild never ran, so the test proves nothing"
        );
        assert_eq!(outcome, Err("stopped".to_string()));
        std::thread::sleep(Duration::from_secs(6).saturating_sub(ended_at.elapsed()));
        assert!(
            !late.exists(),
            "a program the install started outlived its Stop"
        );
    }
}
