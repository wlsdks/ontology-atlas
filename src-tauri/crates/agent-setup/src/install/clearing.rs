//! Remove and Reconnect both delete what a conversation runs on. Here they agree on what must not
//! run meanwhile, in which order it is held, and how a press that did not finish is told.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::{Component, Path, PathBuf};

use tauri::Manager;

use crate::install::setup::commands::app_data_dir;
use crate::install::setup::jobs::SetupJobs;
use crate::install::setup::remove::{NodeKept, remove_setup};
use crate::install::setup::with_programs_here;
use crate::isolation::{self, PASSWORD_DIALOG_TIME};
use crate::not_cleared::Why;

/// The conversations that run on an agent program. They stand above this crate, so the app hands them
/// over as [`ChatsOfTheApp`].
pub trait Chats: Sync {
    /// Refused with a conversation of `runtime_id` that works, starts or waits for the person; nothing
    /// ended then. Until what it answers drops, no new one starts.
    fn hold_for_removal<'a>(
        &'a self,
        runtime_id: &str,
    ) -> Result<Box<dyn HeldChats + 'a>, BusyChat>;
}

/// The idle conversations of a program that is being removed.
pub trait HeldChats {
    fn has_idle_chats(&self) -> bool;

    /// Each one's page then says that it ended, and what was said stays.
    fn end_idle_chats(&mut self) -> Result<(), String>;
}

/// The folder of a conversation a removal would cut off.
#[derive(Debug, PartialEq, Eq)]
pub struct BusyChat {
    pub folder: PathBuf,
}

/// Finds the app's conversations.
pub struct ChatsOfTheApp(pub for<'a> fn(&'a tauri::AppHandle) -> Box<dyn Chats + 'a>);

impl ChatsOfTheApp {
    fn find(app: &tauri::AppHandle) -> Box<dyn Chats + '_> {
        (app.state::<Self>().inner().0)(app)
    }
}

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
    chats: &'a dyn Chats,
    setups: &'a SetupJobs,
}

impl<'a> Users<'a> {
    fn of(app: &'a tauri::AppHandle, chats: &'a dyn Chats) -> Self {
        Self {
            chats,
            setups: app.state::<SetupJobs>().inner(),
        }
    }
}

/// Runs `clear` with no install and no conversation of `runtime_id` alive, and none starting. Installs
/// are held first, conversations second, the sign-in last; every other caller takes them in that order
/// too. Answers what `clear` did and whether open conversations ended.
fn once_nothing_runs<T>(
    users: Users<'_>,
    runtime_id: &str,
    clear: impl FnOnce() -> Result<T, Why>,
) -> Result<(T, bool), NotCleared> {
    let _no_install = users
        .setups
        .hold_for_removal()
        .map_err(|runtime_id| Why::Installing { runtime_id })?;
    let mut hold = users
        .chats
        .hold_for_removal(runtime_id)
        .map_err(|BusyChat { folder }| Why::Busy {
            folder: shown_folder(&folder),
        })?;
    let chats_ended = hold.has_idle_chats();
    let after = |why| NotCleared { why, chats_ended };
    hold.end_idle_chats()
        .map_err(|detail| after(Why::ChatStillRunning { detail }))?;
    let _login = isolation::hold_login(runtime_id);
    clear().map(|done| (done, chats_ended)).map_err(after)
}

/// Deletes the sign-in and the settings of Atlas's own folder for this agent, never its past chats. As
/// Remove, refused while the agent works, and ends its idle conversations.
#[tauri::command(async)]
pub fn acp_reset_connection(
    app: tauri::AppHandle,
    runtime_id: String,
) -> Result<Removed, NotCleared> {
    actor_kit::blocking::in_place(|| {
        let app_data = app_data_dir(&app).map_err(|detail| Why::Failed { detail })?;
        let chats = ChatsOfTheApp::find(&app);
        let ((), chats_ended) =
            once_nothing_runs(Users::of(&app, chats.as_ref()), &runtime_id, || {
                isolation::clear_app_folder(&runtime_id, &app_data, PASSWORD_DIALOG_TIME)?;
                Ok(())
            })?;
        Ok(Removed {
            node_kept: None,
            chats_ended,
        })
    })
}

/// Deletes what Atlas installed and the app folder's sign-in, never a program the person
/// installed. Refused while an Install runs or a conversation of this agent is not idle; ends idle
/// ones before the first deletion.
#[tauri::command(async)]
pub fn acp_setup_remove(app: tauri::AppHandle, runtime_id: String) -> Result<Removed, NotCleared> {
    actor_kit::blocking::in_place(|| {
        let app_data = app_data_dir(&app).map_err(|detail| Why::Failed { detail })?;
        let chats = ChatsOfTheApp::find(&app);
        let (node_kept, chats_ended) =
            once_nothing_runs(Users::of(&app, chats.as_ref()), &runtime_id, || {
                with_programs_here(&app_data, |computer| {
                    remove_setup(&runtime_id, computer, PASSWORD_DIALOG_TIME)
                })
            })?;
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
