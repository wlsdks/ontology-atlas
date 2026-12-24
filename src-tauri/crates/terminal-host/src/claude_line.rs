//! The one line that starts Claude Code. Nothing of the person's is in it: their message waits in a
//! variable, and a session's id is a [`Uuid`](uuid::Uuid), which holds no letter a shell reads.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use crate::account::SYSTEM_SHELL;
use crate::opening::{ClaudeStart, Refusal};

const FIRST_MESSAGE: &str = "ATLAS_FIRST";

/// The system starts no program with more than 1 MiB of arguments and environment together, and the
/// message is Claude Code's argument, beside all that the person's shell exports.
const LONGEST_MESSAGE: usize = 512 * 1024;

/// What follows Claude Code, which left with `$left`, in the same terminal. When it ends the person
/// is in their own shell, as when they start it themselves. Ctrl+Z pauses it (145 and 146 are the two
/// stops), and a line given to a shell runs on after a pause, so that shell says how to go back and
/// `fg` takes them there. `SHLVL` starts anew, or a prompt that shows it would count this line's shell.
const AFTERWARDS: &str = r#"while [ $left -eq 145 ] || [ $left -eq 146 ]; do printf '\n%s\n' 'Claude Code is paused. Type exit to go back to it.'; SHLVL=0 "$SHELL" -l; fg; left=$?; done; SHLVL=0 "$SHELL" -l"#;

pub(crate) struct ClaudeLine {
    pub(crate) shell: PathBuf,
    pub(crate) line: String,
    pub(crate) variable: Option<(&'static str, OsString)>,
}

pub(crate) fn claude_line(account_shell: &Path, start: ClaudeStart) -> Result<ClaudeLine, Refusal> {
    let (session, message, continues) = match start {
        ClaudeStart::First { session, message } => (session, message, false),
        ClaudeStart::Continue { session, message } => (session, message, true),
    };
    if message.len() > LONGEST_MESSAGE || message.contains('\0') {
        return Err(Refusal::MessageNotCarried);
    }
    let has_message = !message.trim().is_empty();
    let mut anew = format!("claude --session-id {session}");
    if has_message {
        anew.push_str(" -- \"$first\"");
    }
    let claude = if continues {
        // Claude Code itself knows whether the conversation exists. A pause is no failure.
        format!(
            "claude --resume {session}; left=$?; case $left in 0|145|146) ;; *) {anew}; left=$?;; esac"
        )
    } else {
        format!("{anew}; left=$?")
    };
    let taken = if has_message {
        format!("first=${FIRST_MESSAGE}; unset {FIRST_MESSAGE}; ")
    } else {
        String::new()
    };
    Ok(ClaudeLine {
        shell: line_shell(account_shell),
        line: format!("{taken}{claude}; {AFTERWARDS}"),
        variable: has_message.then(|| (FIRST_MESSAGE, message.into())),
    })
}

/// The person's own shell when it reads the line, so what their files say of `claude` holds.
fn line_shell(account_shell: &Path) -> PathBuf {
    let reads_it = account_shell
        .file_name()
        .is_some_and(|name| name == "zsh" || name == "bash");
    if reads_it {
        account_shell.to_path_buf()
    } else {
        PathBuf::from(SYSTEM_SHELL)
    }
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use super::*;

    fn first(message: &str) -> Result<ClaudeLine, Refusal> {
        let start = ClaudeStart::First {
            session: Uuid::nil(),
            message: message.into(),
        };
        claude_line(Path::new("/bin/zsh"), start)
    }

    fn going_on(message: &str) -> ClaudeLine {
        let start = ClaudeStart::Continue {
            session: Uuid::nil(),
            message: message.into(),
        };
        claude_line(Path::new("/bin/zsh"), start).unwrap()
    }

    #[test]
    fn the_message_is_in_the_variable_and_never_in_the_line() {
        let told = first("\"; touch /tmp/x; echo $(id) `id`").unwrap();
        let started = format!(
            "first=$ATLAS_FIRST; unset ATLAS_FIRST; claude --session-id {} -- \"$first\"; ",
            Uuid::nil()
        );
        assert!(told.line.starts_with(&started), "{}", told.line);
        assert!(!told.line.contains("touch"));
        assert_eq!(
            told.variable.unwrap().1,
            "\"; touch /tmp/x; echo $(id) `id`"
        );
    }

    #[test]
    fn an_empty_message_is_left_out() {
        let empty = first(" \n").unwrap();
        assert!(
            empty
                .line
                .starts_with(&format!("claude --session-id {}; ", Uuid::nil()))
        );
        assert!(empty.variable.is_none());
        let on = going_on("");
        assert!(
            on.line
                .starts_with(&format!("claude --resume {}; ", Uuid::nil()))
        );
        assert!(on.variable.is_none() && !on.line.contains("$first"));
    }

    #[test]
    fn a_continued_session_carries_the_message_only_for_a_conversation_that_never_began() {
        let on = going_on("$(id)");
        let (resumed, anew) = on.line.split_once("; left=$?; ").unwrap();
        assert!(resumed.ends_with(&format!("claude --resume {}", Uuid::nil())));
        assert!(anew.contains(&format!(
            "claude --session-id {} -- \"$first\"",
            Uuid::nil()
        )));
        assert!(!on.line.contains("$(id)"));
        assert_eq!(on.variable.unwrap().1, "$(id)");
    }

    #[test]
    fn a_message_no_program_can_be_started_with_is_refused() {
        assert!(matches!(first("a\0b"), Err(Refusal::MessageNotCarried)));
        let long = "x".repeat(LONGEST_MESSAGE + 1);
        assert!(matches!(first(&long), Err(Refusal::MessageNotCarried)));
        assert!(first(&"x".repeat(LONGEST_MESSAGE)).is_ok());
    }

    #[test]
    fn a_shell_of_another_kind_leaves_the_line_to_zsh() {
        let read_by = |shell: &str| line_shell(Path::new(shell));
        for own in ["/bin/zsh", "/bin/bash", "/opt/homebrew/bin/bash"] {
            assert_eq!(read_by(own), Path::new(own));
        }
        for other in ["/opt/homebrew/bin/fish", "/bin/tcsh", "/bin/sh", "/opt/nu"] {
            assert_eq!(read_by(other), Path::new("/bin/zsh"));
        }
    }
}
