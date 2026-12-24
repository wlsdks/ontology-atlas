//! Which sign-in a Claude conversation started now would use. A screen asks this when it opens, so
//! nothing is changed here; `claude` may refresh its own files when asked.

use std::path::{Path, PathBuf};
use std::process::Command;

use super::copied_sign_in::{Held, held_in};
use super::sign_in_question::{ANSWER_WAIT, About, ask};

/// The sign-in a conversation started now would use.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum CurrentLogin {
    /// None: the conversation would open and be refused.
    SignedOut,
    /// The one the person made for Atlas.
    App,
    /// One that signs in every folder of this computer: a Console profile in the home folder, or an
    /// organization's managed settings.
    Computer,
}

/// Where Claude Code is and what it may ask.
#[derive(Clone, Copy)]
pub(crate) struct ClaudeFolder<'a> {
    pub cli: &'a Path,
    pub app_data_dir: &'a Path,
    pub path_env: &'a str,
}

impl ClaudeFolder<'_> {
    fn dir(&self) -> PathBuf {
        self.app_data_dir.join("agent-config").join("claude-acp")
    }

    /// Whether Atlas's own folder is signed in now; `None` when `claude` gives no answer, or the
    /// folder's login is being deleted.
    pub(crate) fn signed_in(&self) -> Option<bool> {
        match held_in(&self.dir()) {
            // `claude` would make its files in a folder that holds no login, and might renew a copy.
            #[cfg(target_os = "macos")]
            Held::Copy => Some(false),
            Held::Nothing => Some(false),
            #[cfg(target_os = "macos")]
            Held::Unanswered => None,
            Held::Own => {
                let dir = self.dir();
                ask(
                    About::Folder(dir.clone()),
                    self.question_about(dir),
                    (),
                    ANSWER_WAIT,
                )
            }
        }
    }

    /// `None` when a login may be here and `claude` gives no answer about it.
    pub(crate) fn current_login(&self) -> Option<CurrentLogin> {
        if self.signed_in()? {
            return Some(CurrentLogin::App);
        }
        // One made here stays the person's choice even when it lapsed.
        let everywhere = held_in(&self.dir()) != Held::Own && self.signed_in_everywhere()?;
        Some(if everywhere {
            CurrentLogin::Computer
        } else {
            CurrentLogin::SignedOut
        })
    }

    /// `Err` when a conversation started now would only be refused, so it does not start and the
    /// screen asks for a sign-in. Asks `claude` nothing while the folder holds a sign-in, and an
    /// unanswered question holds no one back.
    pub(crate) fn may_start(&self) -> Result<(), String> {
        if held_in(&self.dir()) == Held::Nothing && self.signed_in_everywhere() == Some(false) {
            return Err(super::SIGN_IN_NEEDED.to_owned());
        }
        Ok(())
    }

    /// Asked of an empty folder, which no login of its own can answer for, and not of Atlas's,
    /// because `claude` makes files wherever it is asked.
    fn signed_in_everywhere(&self) -> Option<bool> {
        let empty = tempfile::tempdir().ok()?;
        ask(
            About::Computer(self.cli.to_path_buf()),
            self.question_about(empty.path().to_path_buf()),
            empty,
            ANSWER_WAIT,
        )
    }

    /// `claude auth status` for `config_dir`, in the session's cleared environment: an inherited
    /// `ANTHROPIC_API_KEY` answers "logged in" for a folder the session cannot use.
    fn question_about(&self, config_dir: PathBuf) -> impl Fn() -> Command + Send + use<> {
        let (cli, path_env) = (self.cli.to_path_buf(), self.path_env.to_owned());
        move || {
            let mut command = Command::new(&cli);
            crate::child_process::no_console::hide_console(&mut command);
            crate::child_process::working_dir::run_from_temp_dir(&mut command);
            crate::acp::launch::runtime_environment::apply_runtime_environment(
                &mut command,
                "claude-acp",
                &path_env,
            );
            command
                .args(["auth", "status"])
                .env("CLAUDE_CONFIG_DIR", &config_dir);
            command
        }
    }
}

#[cfg(all(test, unix))]
mod tests;
