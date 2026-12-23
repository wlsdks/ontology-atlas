//! The setup's native commands: the plan the card and sheet draw, Install, Stop and Remove. Install
//! runs only on the person's press, and only the plan whose lines the sheet showed: a request whose
//! lines differ from the plan built now is refused with `plan-changed`, and the sheet draws again.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::HashMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use tauri::Manager;

use super::remove::Removed;
use super::run::{Effects, Progress, run_plan};
use super::{Facts, Plan, StepKind, StepSize};
use crate::acp;
use crate::acp::clearing::{NotCleared, Users, Why, once_nothing_runs};
use crate::acp::detection::command_lookup::FsProbe;
use crate::acp::install::adapter::{self, AdapterFetches, CacheCheck, FetchPlan};
use crate::acp::isolation::{ClaudeFolder, CurrentLogin};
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
    /// A browser sign-in for this runtime waits for the person.
    signing_in: bool,
}

fn plan_view(plan: &Plan, running: bool, signing_in: bool) -> PlanView {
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
        signing_in,
    }
}

/// One Install in flight per runtime: a second press, from another window too, waits on it. None
/// starts while a removal deletes what one would add.
#[derive(Default)]
pub(crate) struct SetupJobs {
    state: Mutex<Jobs>,
    removal_over: Condvar,
}

#[derive(Default)]
struct Jobs {
    running: HashMap<String, Arc<SetupJob>>,
    removing: bool,
}

/// No Install runs or starts until this drops.
#[must_use]
pub(crate) struct NoInstall<'a>(&'a SetupJobs);

impl Drop for NoInstall<'_> {
    fn drop(&mut self) {
        self.0.jobs().removing = false;
        self.0.removal_over.notify_all();
    }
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
    fn jobs(&self) -> MutexGuard<'_, Jobs> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn once_nothing_is_removed(&self) -> MutexGuard<'_, Jobs> {
        self.removal_over
            .wait_while(self.jobs(), |jobs| jobs.removing)
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// Refuses with the runtime of an Install in flight: whichever it is, it may be adding the
    /// Node.js a removal would take.
    pub(crate) fn hold_for_removal(&self) -> Result<NoInstall<'_>, String> {
        let mut jobs = self.once_nothing_is_removed();
        if let Some(runtime_id) = jobs.running.keys().min() {
            return Err(runtime_id.clone());
        }
        jobs.removing = true;
        Ok(NoInstall(self))
    }

    fn running(&self, runtime_id: &str) -> Option<Arc<SetupJob>> {
        self.jobs().running.get(runtime_id).cloned()
    }

    /// Registers a new job, or hands back the one another press registered first.
    fn claim(&self, runtime_id: &str) -> (Arc<SetupJob>, bool) {
        let mut jobs = self.once_nothing_is_removed();
        if let Some(job) = jobs.running.get(runtime_id) {
            return (Arc::clone(job), false);
        }
        let job = Arc::new(SetupJob::default());
        jobs.running
            .insert(runtime_id.to_string(), Arc::clone(&job));
        (job, true)
    }

    /// Runs `install` as this runtime's job, so Stop, quit and a removal know of it; a press while
    /// another runs waits for that one's outcome.
    pub(crate) fn run(
        &self,
        runtime_id: &str,
        install: impl FnOnce(&Arc<SetupJob>) -> Result<(), String>,
    ) -> Result<(), String> {
        let (job, owner) = self.claim(runtime_id);
        if !owner {
            return job.wait();
        }
        let outcome = install(&job);
        self.finish(runtime_id, &job, outcome.clone());
        outcome
    }

    fn finish(&self, runtime_id: &str, job: &SetupJob, outcome: Result<(), String>) {
        self.jobs().running.remove(runtime_id);
        *job.outcome.lock().unwrap_or_else(PoisonError::into_inner) = Some(outcome);
        job.finished.notify_all();
    }

    /// The app is exiting: every Install stops, and its run removes what it added.
    pub(crate) fn stop_all(&self) {
        for job in self.jobs().running.values() {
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
    read_plan(
        runtime_id,
        &app_data,
        home_dir().as_deref(),
        std::env::var_os("PATH").as_deref(),
    )
}

/// The plan for this computer as it is now. Copies and changes nothing itself; `claude` may refresh
/// its own files when asked whether it is signed in.
fn read_plan(
    runtime_id: &str,
    app_data: &Path,
    home: Option<&Path>,
    path_env: Option<&OsStr>,
) -> Result<Plan, String> {
    with_real_probe(|probe| {
        let sign_in = |cli: &Path, path_env: &str| {
            let terminal = || {
                let args = acp::detection::login_probe::login_probe_args(runtime_id)?;
                (probe.login_ok)(runtime_id, cli, args, path_env)
            };
            ClaudeFolder {
                cli,
                app_data_dir: app_data,
                path_env,
            }
            .current_login(home, terminal)
            .unwrap_or(CurrentLogin::SignedOut)
        };
        super::plan(&super::Inputs {
            runtime_id,
            home,
            path_env,
            app_data,
            probe,
            sign_in: &sign_in,
            node_artifact: acp::install::node::MANAGED_NODE,
        })
    })
}

fn with_real_probe<T>(ask: impl FnOnce(&FsProbe<'_>) -> T) -> T {
    let (is_executable, list_dir, read_text, login_ok) = acp::detection::login_probe::real_probe();
    let probe = FsProbe {
        is_executable: &is_executable,
        list_dir: &list_dir,
        read_text: &read_text,
        login_ok: &login_ok,
    };
    ask(&probe)
}

/// A screen that opens draws this; [`read_plan`] says what that leaves alone.
#[tauri::command(async)]
pub(crate) fn acp_setup_plan(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<PlanView, String> {
    crate::blocking::in_place(|| {
        let running = app
            .try_state::<SetupJobs>()
            .is_some_and(|jobs| jobs.running(&runtime_id).is_some());
        let plan = plan_for(&app, &runtime_id)?;
        let signing_in =
            acp::isolation::sign_in_is_running(&agent_folder(&plan.app_data, &runtime_id));
        Ok(plan_view(&plan, running, signing_in))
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
        jobs.run(&runtime_id, |job| {
            // Read inside the job: a removal that just ended changed what is here.
            let plan = plan_for(&app, &runtime_id)?;
            if plan.shown() != shown {
                return Err("plan-changed".to_string());
            }
            let effects = AppEffects {
                app: app.clone(),
                job: Arc::clone(job),
                home: home_dir(),
            };
            let report = |progress: Progress| {
                acp::runtime::emit_setup_progress(
                    &app,
                    &runtime_id,
                    progress.stage,
                    Some(&progress),
                );
            };
            let outcome = run_plan(&plan, &effects, &job.stop, &report);
            acp::runtime::emit_setup_progress(
                &app,
                &runtime_id,
                if outcome.is_ok() { "done" } else { "failed" },
                None,
            );
            outcome
        })
    })
}

fn agent_folder(app_data: &Path, runtime_id: &str) -> PathBuf {
    app_data.join("agent-config").join(runtime_id)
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

/// Where a browser sign-in for Atlas's own folder stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum SignInState {
    SignedIn,
    /// The attempt still waits for the person.
    Waiting,
    /// No attempt runs, and the folder is not signed in.
    Ended,
    /// No attempt runs, and `claude` gave no answer about the folder.
    Unknown,
}

/// The card asks this after a sign-in press, where the terminal's login would answer for a sign-in
/// that never finished, and when it comes back while one waits.
#[tauri::command(async)]
pub(crate) fn acp_setup_signed_in(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<SignInState, String> {
    crate::blocking::in_place(|| {
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|err| format!("app-data-dir-unavailable:{err}"))?;
        sign_in_state(
            &runtime_id,
            &app_data,
            home_dir().as_deref(),
            std::env::var_os("PATH").as_deref(),
        )
    })
}

fn sign_in_state(
    runtime_id: &str,
    app_data: &Path,
    home: Option<&Path>,
    path_env: Option<&OsStr>,
) -> Result<SignInState, String> {
    // Before the folder: an attempt that finishes between the two reads as signed in, not as ended.
    let waits = acp::isolation::sign_in_is_running(&agent_folder(app_data, runtime_id));
    Ok(
        match folder_signed_in(runtime_id, app_data, home, path_env)? {
            Some(true) => SignInState::SignedIn,
            _ if waits => SignInState::Waiting,
            Some(false) => SignInState::Ended,
            None => SignInState::Unknown,
        },
    )
}

fn folder_signed_in(
    runtime_id: &str,
    app_data: &Path,
    home: Option<&Path>,
    path_env: Option<&OsStr>,
) -> Result<Option<bool>, String> {
    if !super::SETS_UP_IN_APP.contains(&runtime_id) {
        return Err("unsupported".to_string());
    }
    with_real_probe(|probe| {
        let dirs = acp::detection::command_lookup::candidate_bin_dirs(
            home,
            path_env,
            probe,
            Some(&acp::install::cli::managed_cli_bin_dir(app_data)),
            acp::install::node::managed_node_bin_dir(app_data).as_deref(),
        );
        let Some(cli) = acp::registry::registry_agent(runtime_id)
            .and_then(|agent| agent.cli.as_deref())
            .and_then(|name| acp::detection::command_lookup::resolve_command(name, &dirs, probe))
        else {
            return Ok(Some(false));
        };
        let path_env = acp::detection::search_path::joined_without_unjoinable(dirs.iter());
        let folder = ClaudeFolder {
            cli: &cli,
            app_data_dir: app_data,
            path_env: &path_env.to_string_lossy(),
        };
        Ok(folder.signed_in())
    })
}

/// Ends a sign-in still waiting on the browser: the person cancelled it, or opens the page again.
#[tauri::command(async)]
pub(crate) fn acp_setup_stop_sign_in() -> Result<(), String> {
    crate::blocking::in_place(|| {
        acp::isolation::stop_sign_in()
            .map_err(|acp::isolation::StillRunning| "sign-in-still-running".to_string())
    })
}

/// Deletes what Atlas installed and the app folder's sign-in, never a program the person
/// installed. Refused while an Install runs or a conversation of this agent is not idle; ends idle
/// ones, and a sign-in still waiting on the browser, before the first deletion.
#[tauri::command(async)]
pub(crate) fn acp_setup_remove(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<Removed, NotCleared> {
    crate::blocking::in_place(|| {
        let app_data = app.path().app_data_dir().map_err(|err| Why::Failed {
            detail: format!("app-data-dir-unavailable:{err}"),
        })?;
        let (node_kept_for, chats_ended) = once_nothing_runs(
            Users::of(&app),
            &runtime_id,
            &agent_folder(&app_data, &runtime_id),
            || {
                with_real_probe(|probe| {
                    super::remove::remove_setup(
                        &runtime_id,
                        home_dir().as_deref(),
                        std::env::var_os("PATH").as_deref(),
                        &app_data,
                        probe,
                        acp::isolation::PASSWORD_DIALOG_TIME,
                    )
                })
            },
        )?;
        Ok(Removed {
            node_kept_for,
            chats_ended,
        })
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
    jobs.run(runtime_id, |job| {
        run_install_command(command, job, &job.stop, COMMAND_DEADLINE, line)
    })
}

/// Doctor's install of Node.js, registered and stopped as [`run_doctor_install`] is.
pub(crate) fn run_doctor_node_install(
    app: &tauri::AppHandle,
    runtime_id: &str,
    app_data: &Path,
    report: acp::install::node::NodeProgress<'_>,
) -> Result<(), String> {
    let jobs = app.try_state::<SetupJobs>().ok_or("unsupported")?;
    jobs.run(runtime_id, |job| {
        acp::install::node::ensure_managed_node(app_data, &job.stop, report).map(|_| ())
    })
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
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => {}
            Err(err) => break Err(format!("install-failed:{err}")),
        }
        if stop.load(Ordering::SeqCst) || started.elapsed() > deadline {
            let _ = acp::session::agent_process::terminate_tree(key);
            let _ = child.wait();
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
        let _ = handle.join();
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

    /// Opening the map or the Agents page reads the plan and asks detection. With the terminal
    /// signed in, both call Claude ready, and neither makes a folder, file, link or keychain item;
    /// the card's own check is not taken in by the terminal's sign-in.
    #[test]
    fn a_screen_that_opens_leaves_nothing_on_this_computer() {
        let base = crate::test_folder::TestFolder::new("setup-reads");
        let (home, bin, app_data) = (base.join("home"), base.join("bin"), base.join("app"));
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(home.join(".claude").join(".credentials.json"), "{}").unwrap();
        for name in ["node", "npm", "npx"] {
            crate::test_program::write_stand_in(&bin.join(name), "exit 0");
        }
        crate::test_program::write_stand_in(
            &bin.join("claude"),
            "[ -z \"$CLAUDE_CONFIG_DIR\" ] || { mkdir -p \"$CLAUDE_CONFIG_DIR\"; exit 1; }",
        );
        #[cfg(target_os = "macos")]
        let keychain = crate::acp::isolation::test_keychain::KeychainStandIn::install(&[]);
        let path_env = Some(bin.as_os_str());

        let plan = read_plan("claude-acp", &app_data, Some(&home), path_env).unwrap();
        assert_eq!(plan.facts.sign_in, CurrentLogin::Terminal);
        assert!(!plan.facts.atlas_installed);

        let runtimes = with_real_probe(|probe| {
            acp::detection::detect_for_app(Some(&home), path_env, probe, Some(&app_data))
        });
        let claude = runtimes.iter().find(|runtime| runtime.id == "claude-acp");
        assert_eq!(claude.map(|claude| claude.state.as_str()), Some("ready"));

        assert_eq!(
            sign_in_state("claude-acp", &app_data, Some(&home), path_env),
            Ok(SignInState::Ended)
        );

        assert!(!app_data.exists(), "a read left Atlas's folder behind");
        #[cfg(target_os = "macos")]
        assert!(
            keychain
                .calls()
                .iter()
                .all(|call| call[0].starts_with("find-")),
            "a read changed the keychain: {:?}",
            keychain.calls()
        );
    }

    /// A `claude` that is slow or fails right after a sign-in must not read as a sign-in that ended.
    #[test]
    fn a_folder_claude_gives_no_answer_about_is_not_called_signed_out() {
        let base = crate::test_folder::TestFolder::new("setup-silent");
        let (bin, app_data) = (base.join("bin"), base.join("app"));
        let folder = agent_folder(&app_data, "claude-acp");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join(".credentials.json"), "{}").unwrap();
        let state = || sign_in_state("claude-acp", &app_data, None, Some(bin.as_os_str()));
        for (answer, expected) in [
            ("exit 7", SignInState::Unknown),
            (r#"echo '{"loggedIn":false}'"#, SignInState::Ended),
            (r#"echo '{"loggedIn":true}'"#, SignInState::SignedIn),
        ] {
            crate::test_program::write_stand_in(&bin.join("claude"), answer);
            assert_eq!(
                state(),
                Ok(expected),
                "`claude auth status` with `{answer}`"
            );
        }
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
