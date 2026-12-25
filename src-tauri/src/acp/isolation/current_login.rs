//! Which sign-in a Claude conversation started now would use. A screen asks this when it opens, so
//! nothing is changed here; `claude` may refresh its own files when asked.

use std::path::{Path, PathBuf};
use std::process::Command;

use super::copied_sign_in::{Held, held_in};
use super::sign_in_question::{ANSWER_WAIT, About, Said, ask, held_by_a_shell, who};

/// The sign-in a conversation started now would use.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum CurrentLogin {
    /// None: the conversation would open and be refused.
    SignedOut,
    /// The one the person made for Atlas, and the only one: signing it out signs the chats out.
    App,
    /// This computer has one that signs in every folder: an Anthropic Console sign-in made in a
    /// terminal, or an organization's managed settings. Atlas's own folder may hold one too, which
    /// `claude` then uses, so this never says that the computer's is the one in use.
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
        self.said_here().map(|said| said.signed_in)
    }

    fn said_here(&self) -> Option<Said> {
        match held_in(&self.dir()) {
            // `claude` would make its files in a folder that holds no login, and might renew a copy.
            Held::Unmarked | Held::Nothing => Some(Said::bare(false)),
            #[cfg(target_os = "macos")]
            Held::Unanswered => None,
            Held::Own => {
                let dir = self.dir();
                who(
                    About::Folder(dir.clone()),
                    self.question_about(dir, held_by_a_shell),
                    (),
                    ANSWER_WAIT,
                )
            }
        }
    }

    /// Whether a conversation would be signed in. `None` when a login may be here and `claude` gives no
    /// answer about it.
    pub(crate) fn chats_are_signed_in(&self) -> Option<bool> {
        self.said_of_the_chats().map(|said| said.signed_in)
    }

    fn said_of_the_chats(&self) -> Option<Said> {
        let here = self.said_here()?;
        if here.signed_in {
            return Some(here);
        }
        // One made here stays the person's choice even when it lapsed, and no conversation starts over
        // one that nobody made here, so the computer's own answers for neither.
        if matches!(held_in(&self.dir()), Held::Own | Held::Unmarked) {
            return Some(Said::bare(false));
        }
        self.signed_in_everywhere().map(Said::bare)
    }

    /// As [`Self::chats_are_signed_in`], and whose sign-in it is, which takes one question more.
    pub(crate) fn current_login(&self) -> Option<CurrentLogin> {
        self.current_login_and_address().map(|(login, _)| login)
    }

    /// The address is the one of Atlas's own folder, which the chats use before the computer's.
    pub(crate) fn current_login_and_address(&self) -> Option<(CurrentLogin, Option<String>)> {
        let said = self.said_of_the_chats()?;
        let login = if !said.signed_in {
            CurrentLogin::SignedOut
        } else if self.signed_in_everywhere() == Some(true) {
            CurrentLogin::Computer
        } else {
            CurrentLogin::App
        };
        Some((login, said.address))
    }

    /// `Err` when a conversation started now would only be refused, or would run on a sign-in the
    /// person did not make for it, so it does not start and the screen asks for a sign-in. Asks
    /// `claude` nothing while the folder holds a sign-in, and an unanswered question holds no one back.
    pub(crate) fn may_start(&self) -> Result<(), String> {
        let needs_one = match held_in(&self.dir()) {
            Held::Own => false,
            #[cfg(target_os = "macos")]
            Held::Unanswered => false,
            Held::Unmarked => true,
            Held::Nothing => self.signed_in_everywhere() == Some(false),
        };
        if needs_one {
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
            self.question_about(empty.path().to_path_buf(), |cli| Command::new(cli)),
            empty,
            ANSWER_WAIT,
        )
    }

    /// `claude auth status` for `config_dir`, in the session's cleared environment: an inherited
    /// `ANTHROPIC_API_KEY` answers "logged in" for a folder the session cannot use.
    fn question_about(
        &self,
        config_dir: PathBuf,
        started: fn(&Path) -> Command,
    ) -> impl Fn() -> Command + Send + use<> {
        let (cli, path_env) = (self.cli.to_path_buf(), self.path_env.to_owned());
        move || {
            let mut command = started(&cli);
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
