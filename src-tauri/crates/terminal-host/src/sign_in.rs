//! Who is signed in to an agent's command line tool, asked of the tool itself in the person's own
//! shell, so the answer is about what a terminal of Work opens. Atlas opens no sign-in file and no
//! keychain item, and keeps the answer in memory only.

use std::ffi::OsString;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

mod address;
#[cfg(target_os = "macos")]
mod asking;
#[cfg(target_os = "macos")]
mod line;

pub use address::address_in_folder;
#[cfg(target_os = "macos")]
pub use asking::SignIns;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tool {
    Claude,
    Codex,
}

/// Who wants a question put.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum By {
    /// A press.
    Person,
    /// A screen that keeps itself true.
    Itself,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Question {
    pub tool: Tool,
    /// The folder of one account of Claude Code's, letter for letter. No path, as two paths that differ
    /// by a slash at the end are equal and two sign-ins. None for the terminal's own.
    pub account: Option<OsString>,
    /// Where it is asked, as a program may answer by its folder. None for the person's home.
    pub folder: Option<PathBuf>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Answered {
    NotSupportedHere,
    /// The person's startup files did not come to an end, or no shell started: the tool was not
    /// asked.
    NoShell,
    /// The shell knows no such command.
    NoProgram,
    Program {
        /// None where the shell opens an alias or a function of the person's. An account of the list opens
        /// past those.
        path: Option<String>,
        version: Option<String>,
        sign_in: SignIn,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase")]
pub enum SignIn {
    /// Codex names no address, nor does Claude Code for every way to sign in.
    SignedIn {
        address: Option<String>,
    },
    /// The tool uses this setting before any sign-in. Its value is never read. None where the tool
    /// does not say which one.
    Key {
        name: Option<String>,
    },
    SignedOut,
    /// A Claude Code whose question can lose a sign-in, or whose version could not be read.
    NotAsked,
    /// What opens names the folder of an account itself, so whose account a terminal opens is not
    /// Atlas's to say. `address` is who the tool then said is signed in, where it was asked.
    ShellDecides {
        address: Option<String>,
    },
    /// The tool ended without an answer Atlas can read.
    Unclear,
}

/// The sign-ins of a system Atlas runs no terminal on.
#[cfg(not(target_os = "macos"))]
#[derive(Clone, Default)]
pub struct SignIns(());

#[cfg(not(target_os = "macos"))]
impl SignIns {
    pub fn ask(&self, _question: &Question, _patience: std::time::Duration) -> Option<Answered> {
        Some(Answered::NotSupportedHere)
    }

    pub fn anew(&self, _question: &Question, _by: By) {}

    pub fn forget_answered(&self, _question: &Question) {}

    pub fn go_past_a_held_one(&self, _question: &Question) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The names `src/shared/lib/agent-accounts/agent-accounts-link.ts` reads.
    #[test]
    fn an_answer_has_the_names_the_page_reads() {
        let answer = Answered::Program {
            path: None,
            version: Some("2.1.358".into()),
            sign_in: SignIn::SignedIn { address: None },
        };
        let written = serde_json::to_value(answer).unwrap();
        let read = serde_json::json!({
            "is": "program", "path": null, "version": "2.1.358",
            "signIn": { "is": "signedIn", "address": null },
        });
        assert_eq!(written, read);
        assert_eq!(
            serde_json::from_str::<Tool>("\"codex\"").unwrap(),
            Tool::Codex
        );
    }
}
