//! The setup's native commands: the plan the card and sheet draw, Install, Stop and Remove. Install
//! runs only on the person's press, and only the plan whose lines the sheet showed: a request whose
//! lines differ from the plan built now is refused with `plan-changed`, and the sheet draws again.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use tauri::Manager;

use super::effects::{AppEffects, run_for_job};
use super::jobs::{SetupJob, SetupJobs};
use super::remove::Removed;
use super::run::{Progress, run_plan};
use super::{Facts, Plan, StepKind, StepSize};
use crate::acp;
use crate::acp::clearing::{NotCleared, Users, Why, once_nothing_runs};
use crate::acp::detection::command_lookup::FsProbe;
use crate::acp::install::answers::AgentPrograms;
use crate::acp::install::cli::AgentPackage;
use crate::acp::install::failure::{InstallError, Program, Reason};
use crate::acp::install::node::{NodeProgress, ensure_managed_node};
use crate::acp::isolation::{ClaudeFolder, CurrentLogin};
use crate::acp::runtime::{AcpInstallProgress, setup_progress};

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
    /// Its last step report, as the event carried it; the screen may have come after that.
    progress: Option<AcpInstallProgress>,
    /// A browser sign-in for this runtime waits for the person.
    signing_in: bool,
    /// Why the last Install ended, if it failed and none has started since.
    last_failure: Option<InstallError>,
}

fn plan_view(
    plan: &Plan,
    job: Option<&SetupJob>,
    signing_in: bool,
    last_failure: Option<InstallError>,
) -> PlanView {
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
        running: job.is_some(),
        progress: job.and_then(SetupJob::last_progress),
        signing_in,
        last_failure,
    }
}

fn home_dir() -> Option<PathBuf> {
    crate::home::home_folder()
}

fn plan_for(app: &tauri::AppHandle, runtime_id: &str) -> Result<Plan, InstallError> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|err| InstallError::failed(format!("app-data-dir-unavailable:{err}")))?;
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
) -> Result<Plan, InstallError> {
    with_real_probe(home, path_env, app_data, |probe| {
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
            .unwrap_or_else(|| {
                // No answer is not "signed out": a login is here, and a chat can still say better.
                if acp::isolation::signed_in_here(&agent_folder(app_data, runtime_id)) {
                    CurrentLogin::App
                } else {
                    CurrentLogin::Terminal
                }
            })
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

fn with_real_probe<T>(
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    app_data: &Path,
    ask: impl FnOnce(&FsProbe<'_>) -> T,
) -> T {
    let (_, list_dir, read_text, login_ok) = acp::detection::login_probe::real_probe();
    let programs = AgentPrograms::new(home, path_env, Some(app_data));
    let is_executable = |path: &Path| programs.count(path);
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
) -> Result<PlanView, InstallError> {
    crate::blocking::in_place(|| {
        let jobs = app.try_state::<SetupJobs>().ok_or(Reason::Unsupported)?;
        // Before the plan: a run that ends in between must not leave an old plan beside "not running".
        let job = jobs.running(&runtime_id);
        let plan = plan_for(&app, &runtime_id)?;
        if plan.install_steps().next().is_none() {
            jobs.forget_failure(&runtime_id);
        }
        let signing_in =
            acp::isolation::sign_in_is_under_way(&agent_folder(&plan.app_data, &runtime_id));
        let last_failure = jobs.last_failure(&runtime_id);
        Ok(plan_view(&plan, job.as_deref(), signing_in, last_failure))
    })
}

/// Only on the Install press, with the lines the sheet showed. Waits until the run ends; a closed
/// dock does not end it, and a quit waits for it to take away what it added.
#[tauri::command(async)]
pub(crate) fn acp_setup_run(
    app: tauri::AppHandle,
    runtime_id: String,
    shown: Vec<String>,
) -> Result<(), InstallError> {
    let install = || {
        let jobs = app.try_state::<SetupJobs>().ok_or(Reason::Unsupported)?;
        jobs.run_or_join(&runtime_id, |job| {
            // Read inside the job: a removal that just ended changed what is here.
            let plan = plan_for(&app, &runtime_id)?;
            if plan.shown() != shown {
                return Err(Reason::PlanChanged.into());
            }
            let effects = AppEffects {
                app: app.clone(),
                job: Arc::clone(job),
                home: home_dir(),
                programs: AgentPrograms::here(Some(&plan.app_data)),
            };
            let send = |event| acp::runtime::send_install_progress(&app, event);
            let report = |progress: Progress| {
                send(setup_progress(&runtime_id, progress.stage, Some(&progress)));
            };
            let outcome = run_plan(&plan, &effects, &job.stop, &report);
            let end = if outcome.is_ok() { "done" } else { "failed" };
            send(setup_progress(&runtime_id, end, None));
            outcome
        })
    };
    crate::blocking::in_place_to_the_end(install).unwrap_or_else(|_| Err(Reason::Stopped.into()))
}

fn agent_folder(app_data: &Path, runtime_id: &str) -> PathBuf {
    app_data.join("agent-config").join(runtime_id)
}

/// Ends the Install in flight; its run then removes what it added.
#[tauri::command(async)]
pub(crate) fn acp_setup_stop(app: tauri::AppHandle, runtime_id: String) {
    crate::blocking::in_place(|| {
        if let Some(job) = app
            .try_state::<SetupJobs>()
            .and_then(|jobs| jobs.running(&runtime_id))
        {
            job.stop();
        }
    });
}

/// Where a browser sign-in for Atlas's own folder stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum SignInState {
    SignedIn,
    /// The person's sign-in is under way, whatever login the folder already holds.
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
    // Before `claude` is asked: the folder may still answer for the login the person is replacing.
    if acp::isolation::sign_in_is_under_way(&agent_folder(app_data, runtime_id)) {
        return Ok(SignInState::Waiting);
    }
    Ok(
        match folder_signed_in(runtime_id, app_data, home, path_env)? {
            Some(true) => SignInState::SignedIn,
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
    with_real_probe(home, path_env, app_data, |probe| {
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
        let path_env = machine_calls::program_search::joined_without_unjoinable(dirs.iter());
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
        let (home, path_env) = (home_dir(), std::env::var_os("PATH"));
        let (node_kept, chats_ended) = once_nothing_runs(
            Users::of(&app),
            &runtime_id,
            &agent_folder(&app_data, &runtime_id),
            || {
                with_real_probe(home.as_deref(), path_env.as_deref(), &app_data, |probe| {
                    super::remove::remove_setup(
                        &runtime_id,
                        home.as_deref(),
                        path_env.as_deref(),
                        &app_data,
                        probe,
                        acp::isolation::PASSWORD_DIALOG_TIME,
                    )
                })
            },
        )?;
        if let Some(jobs) = app.try_state::<SetupJobs>() {
            jobs.forget_failure(&runtime_id);
        }
        Ok(Removed {
            node_kept,
            chats_ended,
        })
    })
}

/// Check connection's install of an agent program, run as Install runs npm: registered as this
/// runtime's job, so Stop (`acp_setup_stop`) and quit end it, and undone when it fails. A press
/// while an Install of this runtime runs waits for that one instead.
pub(crate) fn run_doctor_install(
    app: &tauri::AppHandle,
    begun: AcpInstallProgress,
    app_data: &Path,
    command: Command,
    line: &dyn Fn(&str),
) -> Result<(), InstallError> {
    let jobs = app.try_state::<SetupJobs>().ok_or(Reason::Unsupported)?;
    let runtime_id = begun.install_of().ok_or(Reason::Unsupported)?.to_string();
    let runtime_id = runtime_id.as_str();
    jobs.run_or_join(runtime_id, |job| {
        job.note_progress(begun);
        let package = AgentPackage::of(runtime_id, app_data).ok_or(Reason::Unsupported)?;
        let run = || run_for_job(command, job, line).map_err(InstallError::npm);
        let programs = AgentPrograms::here(Some(app_data));
        if programs.count(&package.program_path()) {
            // npm keeps what it had when it cannot replace it.
            return run();
        }
        let package = super::run::begin(package)?;
        run()?;
        let program = package.program_path();
        if !programs.starts(&program) {
            return Err(InstallError::from(Reason::DoesNotStart {
                program: Program::Cli,
            }));
        }
        super::run::finished(&package)?;
        package.keep();
        Ok(())
    })
}

/// Atlas's older Node.js copies go once its new one answers; the app's start asks too, for a copy
/// a chat still ran on when the new one arrived.
pub(crate) fn delete_replaced_node(app_data: &Path) {
    if let Some(artifact) = &acp::install::node::MANAGED_NODE {
        acp::install::node::older::delete_replaced(app_data, artifact, &|node| {
            AgentPrograms::here(Some(app_data)).starts(node)
        });
    }
}

/// Check connection's install of Node.js, as this runtime's job for the same reasons.
pub(crate) fn run_doctor_node_install(
    app: &tauri::AppHandle,
    runtime_id: &str,
    app_data: &Path,
    report: NodeProgress<'_>,
) -> Result<(), InstallError> {
    let jobs = app.try_state::<SetupJobs>().ok_or(Reason::Unsupported)?;
    jobs.run_or_join(runtime_id, |job| {
        let unpack = |command: Command| run_for_job(command, job, &|_| {});
        ensure_managed_node(app_data, &unpack, &job.stop, report)?;
        delete_replaced_node(app_data);
        Ok(())
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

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
            crate::test_program::write_stand_in(&bin.join(name), "echo v24.0.0");
        }
        crate::test_program::write_stand_in(
            &bin.join("claude"),
            "[ \"$1\" = --version ] && { echo '2.1.237 (Claude Code)'; exit 0; }; [ -z \"$CLAUDE_CONFIG_DIR\" ] || { mkdir -p \"$CLAUDE_CONFIG_DIR\"; exit 1; }",
        );
        #[cfg(target_os = "macos")]
        let keychain = crate::acp::isolation::test_keychain::KeychainStandIn::install(&[]);
        let path_env = Some(bin.as_os_str());

        let plan = read_plan("claude-acp", &app_data, Some(&home), path_env).unwrap();
        assert_eq!(plan.facts.sign_in, CurrentLogin::Terminal);
        assert!(!plan.facts.atlas_installed);

        let runtimes = with_real_probe(Some(&home), path_env, &app_data, |probe| {
            acp::detection::detect_for_app(Some(&home), path_env, probe, Some(&app_data))
        });
        let claude = runtimes.iter().find(|runtime| runtime.id == "claude-acp");
        assert_eq!(claude.map(|claude| claude.state.as_str()), Some("ready"));

        assert_eq!(
            folder_signed_in("claude-acp", &app_data, Some(&home), path_env),
            Ok(Some(false))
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

    /// The person's own Claude Code does not start and their Node.js is too old. Neither counts,
    /// and Atlas's own copies, once they are here, are what the search path leads with.
    #[test]
    fn programs_that_cannot_be_used_are_installed_and_atlas_s_own_win() {
        let base = crate::test_folder::TestFolder::new("setup-unusable");
        let (home, bin, app_data) = (base.join("home"), base.join("bin"), base.join("app"));
        for dir in [&home, &bin] {
            std::fs::create_dir_all(dir).unwrap();
        }
        #[cfg(target_os = "macos")]
        let _keychain = crate::acp::isolation::test_keychain::KeychainStandIn::install(&[]);
        let put = |dir: &Path, name: &str, body: &str| {
            std::fs::create_dir_all(dir).unwrap();
            crate::test_program::write_stand_in(&dir.join(name), body);
        };
        for name in ["node", "npm", "npx"] {
            put(&bin, name, "echo v18.20.0");
        }
        put(
            &bin,
            "claude",
            "echo 'native binary not installed' >&2; exit 1",
        );
        // Only what stands in the test's folders is found: the machine's own Node.js would answer.
        let read = || {
            with_real_probe(Some(&home), Some(bin.as_os_str()), &app_data, |probe| {
                let here = |path: &Path| path.starts_with(&*base) && (probe.is_executable)(path);
                super::super::plan(&super::super::Inputs {
                    runtime_id: "claude-acp",
                    home: Some(&home),
                    path_env: Some(bin.as_os_str()),
                    app_data: &app_data,
                    probe: &FsProbe {
                        is_executable: &here,
                        ..*probe
                    },
                    sign_in: &|_, _| CurrentLogin::App,
                    node_artifact: acp::install::node::MANAGED_NODE,
                })
                .unwrap()
            })
        };
        let kinds = |plan: &Plan| plan.steps.iter().map(|step| step.kind).collect::<Vec<_>>();
        let before = read();
        assert_eq!(
            kinds(&before)[..2],
            [StepKind::Node, StepKind::Cli],
            "{:?}",
            before.facts
        );

        let own_node = acp::install::node::managed_node_bin_dir(&app_data).unwrap();
        for name in ["node", "npm", "npx"] {
            put(&own_node, name, "echo v24.22.1");
        }
        put(
            &acp::install::cli::managed_cli_bin_dir(&app_data),
            "claude",
            "echo 2.1.237",
        );
        let after = read();
        assert_eq!(kinds(&after), vec![StepKind::Connector]);
        let (launch, _) = after.connector.unwrap();
        assert_eq!(launch.program, own_node.join("npx"));
        let first_node = std::env::split_paths(&launch.path_env)
            .find(|dir| dir.join("node").exists() && dir.starts_with(&*base));
        assert_eq!(first_node, Some(own_node));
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
            crate::test_program::write_stand_in(
                &bin.join("claude"),
                &format!("[ \"$1\" = --version ] && {{ echo 2.1.237; exit 0; }}; {answer}"),
            );
            assert_eq!(
                state(),
                Ok(expected),
                "`claude auth status` with `{answer}`"
            );
        }
    }

    /// The person signs in to use another account while the old one still answers. The state is that
    /// of the sign-in they started, and `claude` is not even asked.
    #[test]
    fn a_sign_in_under_way_waits_whatever_login_the_folder_holds() {
        let _one = acp::isolation::TEST_ATTEMPTS
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let base = crate::test_folder::TestFolder::new("setup-other-account");
        let (bin, app_data) = (base.join("bin"), base.join("app"));
        let folder = agent_folder(&app_data, "claude-acp");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join(".credentials.json"), "{}").unwrap();
        crate::test_program::write_stand_in(
            &bin.join("claude"),
            r#"[ "$1" = --version ] && { echo 2.1.237; exit 0; }; echo '{"loggedIn":true}'"#,
        );
        let state = || sign_in_state("claude-acp", &app_data, None, Some(bin.as_os_str()));
        let press = acp::isolation::SignInPress::now(&folder);
        assert_eq!(state(), Ok(SignInState::Waiting));
        drop(press);
        assert_eq!(state(), Ok(SignInState::SignedIn));
    }

    /// Signed in only through Atlas, and `claude` is slow. The card calls the agent ready, and the
    /// list beside it keeps the agent open to a chat instead of asking for a sign-in.
    #[test]
    fn a_silent_claude_does_not_send_a_signed_in_person_to_the_browser() {
        let base = crate::test_folder::TestFolder::new("setup-slow");
        let (home, bin, app_data) = (base.join("home"), base.join("bin"), base.join("app"));
        let folder = agent_folder(&app_data, "claude-acp");
        for dir in [&home, &bin, &folder] {
            std::fs::create_dir_all(dir).unwrap();
        }
        #[cfg(target_os = "macos")]
        let _keychain = crate::acp::isolation::test_keychain::KeychainStandIn::install(&[]);
        for name in ["node", "npm", "npx"] {
            crate::test_program::write_stand_in(&bin.join(name), "echo v24.0.0");
        }
        // The terminal answers "signed out"; about Atlas's folder it says nothing.
        crate::test_program::write_stand_in(
            &bin.join("claude"),
            "[ \"$1\" = --version ] && { echo 2.1.237; exit 0; }; [ -z \"$CLAUDE_CONFIG_DIR\" ] && exit 1; exit 7",
        );
        std::fs::write(folder.join(".credentials.json"), "{}").unwrap();
        let path_env = Some(bin.as_os_str());
        let sign_in = || {
            let plan = read_plan("claude-acp", &app_data, Some(&home), path_env).unwrap();
            plan.facts.sign_in
        };
        assert_eq!(sign_in(), CurrentLogin::Terminal);
        std::fs::write(folder.join(".atlas-signed-in-here"), "").unwrap();
        assert_eq!(sign_in(), CurrentLogin::App);
        let runtimes = with_real_probe(Some(&home), path_env, &app_data, |probe| {
            acp::detection::detect_for_app(Some(&home), path_env, probe, Some(&app_data))
        });
        let claude = runtimes.iter().find(|runtime| runtime.id == "claude-acp");
        assert_eq!(
            claude.map(|claude| claude.state.as_str()),
            Some("login-unknown")
        );
    }

    /// npm may say nothing for a minute. A person who comes back meanwhile reads the step that runs,
    /// from the plan alone, and nothing of a run that is over.
    #[test]
    fn the_plan_carries_the_step_an_install_is_at() {
        let base = crate::test_folder::TestFolder::new("setup-step");
        #[cfg(target_os = "macos")]
        let _keychain = crate::acp::isolation::test_keychain::KeychainStandIn::install(&[]);
        for name in ["node", "npm", "npx", "claude"] {
            crate::test_program::write_stand_in(&base.join(name), "echo v24.0.0");
        }
        let (app_data, path_env) = (base.join("app"), Some(base.as_os_str()));
        let plan = read_plan("claude-acp", &app_data, Some(&base), path_env).unwrap();
        let jobs = SetupJobs::default();
        let progress = || {
            let job = jobs.running("claude-acp");
            let view = plan_view(&plan, job.as_deref(), false, None);
            serde_json::to_value(view).unwrap()["progress"].clone()
        };
        jobs.run_or_join("claude-acp", |_| {
            assert!(progress().is_null(), "nothing reported yet");
            let now = Progress {
                step: 2,
                steps: 3,
                kind: StepKind::Cli,
                stage: "started",
                done: None,
                total: Some(9),
                note: None,
            };
            let sent = setup_progress("claude-acp", now.stage, Some(&now));
            jobs.note_progress(&sent);
            for not_its_own in [("claude-acp", "adapter"), ("codex-acp", "cli")] {
                let (id, of) = not_its_own;
                jobs.note_progress(&AcpInstallProgress::at_stage(id, of, "downloading"));
            }
            let event = serde_json::to_value(sent).unwrap();
            assert_eq!(event["step"], 2);
            assert_eq!(event["stepKind"], "cli");
            assert_eq!(progress(), event, "not the event the screen knows");
            Ok(())
        })
        .unwrap();
        assert!(progress().is_null(), "a run that is over still shows");
    }
}
