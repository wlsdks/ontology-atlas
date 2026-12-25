//! Remove and Reconnect both delete what a conversation runs on. Here they agree on what must not
//! run meanwhile, in which order it is held, and how a press that did not finish is told.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::{Component, Path};
use std::time::Duration;

use tauri::Manager;

use agent_setup::doctor;
use agent_setup::install::adapter::AdapterFetches;
use agent_setup::install::setup::commands::{agent_folder, home_dir, with_real_probe};
use agent_setup::install::setup::jobs::SetupJobs;
use agent_setup::install::setup::remove::{NodeKept, remove_setup};
use agent_setup::isolation::{self, PASSWORD_DIALOG_TIME};
use agent_setup::not_cleared::{KeptBy, Why};
use agent_setup::runtime::doctor_context;

use crate::acp::session::{AcpSessions, BusyChat};

/// What the page is told about a press that did not finish.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotCleared {
    #[serde(flatten)]
    pub why: Why,
    /// Open conversations were ended before it failed.
    pub chats_ended: bool,
}

impl From<Why> for NotCleared {
    fn from(why: Why) -> Self {
        Self {
            why,
            chats_ended: false,
        }
    }
}

/// What Remove did.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Removed {
    pub node_kept: Option<NodeKept>,
    pub chats_ended: bool,
}

/// What of the app could be using what is about to go.
#[derive(Clone, Copy)]
struct Users<'a> {
    pub sessions: &'a AcpSessions,
    pub setups: &'a SetupJobs,
    pub fetches: &'a AdapterFetches,
}

impl<'a> Users<'a> {
    fn of(app: &'a tauri::AppHandle) -> Self {
        Self {
            sessions: app.state::<AcpSessions>().inner(),
            setups: app.state::<SetupJobs>().inner(),
            fetches: app.state::<AdapterFetches>().inner(),
        }
    }
}

/// The longest a press waits for `claude` to finish an answer about the sign-in it deletes.
const QUESTION_WAIT: Duration = Duration::from_secs(20);

/// Runs `clear` with no install, no conversation and no browser sign-in of `runtime_id` alive, none
/// starting, and nothing bringing its sign-in back. Installs are held first, conversations second,
/// the sign-in last; every other caller takes them in that order too. Answers what `clear` did and
/// whether open conversations ended.
fn once_nothing_runs<T>(
    users: Users<'_>,
    runtime_id: &str,
    config_dir: &Path,
    clear: impl FnOnce() -> Result<T, Why>,
) -> Result<(T, bool), NotCleared> {
    let _no_install = users
        .setups
        .hold_for_removal()
        .map_err(|runtime_id| Why::Installing { runtime_id })?;
    let _no_fetch = users
        .fetches
        .hold_for_removal(runtime_id)
        .ok_or_else(|| Why::Installing {
            runtime_id: runtime_id.to_string(),
        })?;
    let mut hold = users
        .sessions
        .hold_for_removal(runtime_id)
        .map_err(|BusyChat { folder }| Why::Busy {
            folder: shown_folder(&folder),
        })?;
    let chats_ended = hold.has_idle_chats();
    let after = |why| NotCleared { why, chats_ended };
    hold.end_idle_chats()
        .map_err(|detail| after(Why::ChatStillRunning { detail }))?;
    let _login = isolation::hold_login(runtime_id);
    isolation::stop_sign_in_for(config_dir).map_err(|isolation::StillRunning| {
        after(Why::SignInKept {
            by: KeptBy::Browser,
            detail: "sign-in-still-running".to_string(),
        })
    })?;
    // Nothing may end a question, so a deletion waits for it.
    let _no_questions =
        isolation::hold_questions(config_dir, QUESTION_WAIT).map_err(|isolation::StillAsked| {
            after(Why::SignInKept {
                by: KeptBy::File,
                detail: "sign-in-question-still-running".to_string(),
            })
        })?;
    clear().map(|done| (done, chats_ended)).map_err(after)
}

/// Returns the re-verified value, never a bare claim. As Remove, refused while the agent works, and
/// ends its idle conversations.
#[tauri::command(async)]
pub fn acp_reset_connection(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<Vec<doctor::AcpCheck>, NotCleared> {
    actor_kit::blocking::in_place(|| {
        let failed = |detail| Why::Failed { detail };
        let ctx = doctor_context(&app, &runtime_id).map_err(failed)?;
        let chats_ended = match isolation::isolation_for(&runtime_id) {
            Some(spec) => {
                let ((), chats_ended) = once_nothing_runs(
                    Users::of(&app),
                    &runtime_id,
                    &spec.dir(&ctx.app_data_dir),
                    || doctor::reset_connection(&ctx.borrow(), PASSWORD_DIALOG_TIME),
                )?;
                chats_ended
            }
            // Atlas made nothing for this agent, so nothing is deleted and nothing has to end.
            None => false,
        };
        let after = doctor_context(&app, &runtime_id).map_err(|detail| NotCleared {
            why: failed(detail),
            chats_ended,
        })?;
        Ok(doctor::diagnose(&after.borrow()))
    })
}

/// Deletes what Atlas installed and the app folder's sign-in, never a program the person
/// installed. Refused while an Install runs or a conversation of this agent is not idle; ends idle
/// ones, and a sign-in still waiting on the browser, before the first deletion.
#[tauri::command(async)]
pub fn acp_setup_remove(app: tauri::AppHandle, runtime_id: String) -> Result<Removed, NotCleared> {
    actor_kit::blocking::in_place(|| {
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
                    remove_setup(
                        &runtime_id,
                        home.as_deref(),
                        path_env.as_deref(),
                        &app_data,
                        probe,
                        PASSWORD_DIALOG_TIME,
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

/// The last two names of a path: two folders are often both called `app`.
fn shown_folder(folder: &Path) -> String {
    let names: Vec<_> = folder
        .components()
        .filter_map(|part| match part {
            Component::Normal(name) => Some(Path::new(name)),
            _ => None,
        })
        .collect();
    match names.as_slice() {
        [] => folder.display().to_string(),
        [name] => name.display().to_string(),
        [.., parent, name] => parent.join(name).display().to_string(),
    }
}

#[cfg(test)]
mod tests;
