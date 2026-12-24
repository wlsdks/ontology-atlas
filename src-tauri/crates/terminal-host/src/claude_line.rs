//! The one line that starts Claude Code. Nothing of the person's is in it: their message waits in a
//! variable, and a session's id is a [`Uuid`](uuid::Uuid), which holds no letter a shell reads.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use crate::account::SYSTEM_SHELL;
use crate::agent_marks::AgentMarks;
use crate::opening::{ClaudeStart, Refusal};

const FIRST_MESSAGE: &str = "ATLAS_FIRST";

/// The system starts no program with more than 1 MiB of arguments and environment together, and the
/// message is Claude Code's argument, beside all that the person's shell exports.
const LONGEST_MESSAGE: usize = 512 * 1024;

pub(crate) struct ClaudeLine {
    pub(crate) shell: PathBuf,
    pub(crate) line: String,
    pub(crate) variable: Option<(&'static str, OsString)>,
}

/// The options a startup file set hold in the line too, so an ended Claude Code must not end the
/// shell, and Ctrl+C while it loads must not end the line.
const BEFORE: &str = r#"set +e; [ -z "${ZSH_VERSION-}" ] || unsetopt err_return; trap : INT"#;

pub(crate) fn claude_line(
    account_shell: &Path,
    start: ClaudeStart,
    marks: &AgentMarks,
) -> Result<ClaudeLine, Refusal> {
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
        anew.push_str(" -- \"$1\"");
    }
    let claude = if continues {
        // 1 is Claude Code's own refusal. One that was paused, stopped or killed had begun.
        format!("claude --resume {session}; left=$?; if [ $left -eq 1 ]; then {anew}; left=$?; fi")
    } else {
        format!("{anew}; left=$?")
    };
    let taken = if has_message {
        // No option of a shell exports a positional parameter to all it starts.
        format!("set -- \"${FIRST_MESSAGE}\"; unset {FIRST_MESSAGE}; ")
    } else {
        String::new()
    };
    Ok(ClaudeLine {
        shell: line_shell(account_shell),
        line: format!(
            "{BEFORE}; {}; {taken}{claude}; {}",
            marks.runs(),
            afterwards(marks)
        ),
        variable: has_message.then(|| (FIRST_MESSAGE, message.into())),
    })
}

/// What follows Claude Code, which left with `$left`, in the same terminal. When it ends the person
/// is in their own shell, as when they start it themselves. Ctrl+Z pauses it (145 and 146 are the two
/// stops), and a line given to a shell runs on after a pause, so that shell says how to go back and
/// `fg` takes them there. `SHLVL` starts anew, or a prompt that shows it would count this line's shell.
fn afterwards(marks: &AgentMarks) -> String {
    let (runs, left) = (marks.runs(), marks.left());
    format!(
        r#"while {left}; [ $left -eq 145 ] || [ $left -eq 146 ]; do printf '\n%s\n' 'Claude Code is paused. Type exit to go back to it.'; SHLVL=0 "$SHELL" -l; {runs}; fg; left=$?; done; SHLVL=0 "$SHELL" -l"#
    )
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

    fn told(start: ClaudeStart) -> Result<(ClaudeLine, String), Refusal> {
        let marks = AgentMarks::new();
        let told = claude_line(Path::new("/bin/zsh"), start, &marks)?;
        let own = told
            .line
            .strip_prefix(&format!("{BEFORE}; {}; ", marks.runs()));
        let own = own.and_then(|own| own.strip_suffix(&afterwards(&marks)));
        let own = own.expect("it stands between the two").to_string();
        Ok((told, own))
    }

    /// The line, and the part of it that is its own.
    fn first(message: &str) -> Result<(ClaudeLine, String), Refusal> {
        let (session, message) = (Uuid::nil(), message.into());
        told(ClaudeStart::First { session, message })
    }

    fn going_on(message: &str) -> (ClaudeLine, String) {
        let (session, message) = (Uuid::nil(), message.into());
        told(ClaudeStart::Continue { session, message }).unwrap()
    }

    #[test]
    fn the_message_is_in_the_variable_and_never_in_the_line() {
        let (told, own) = first("\"; touch /tmp/x; echo $(id) `id`").unwrap();
        assert_eq!(
            own,
            format!(
                "set -- \"$ATLAS_FIRST\"; unset ATLAS_FIRST; claude --session-id {} -- \"$1\"; left=$?; ",
                Uuid::nil()
            )
        );
        assert_eq!(
            told.variable.unwrap().1,
            "\"; touch /tmp/x; echo $(id) `id`"
        );
    }

    #[test]
    fn an_empty_message_is_left_out() {
        for (told, _) in [first(" \n").unwrap(), going_on("")] {
            assert!(told.variable.is_none());
            assert!(!told.line.contains("$1") && !told.line.contains(FIRST_MESSAGE));
        }
    }

    #[test]
    fn a_continued_session_carries_the_message_only_into_a_new_beginning() {
        let (on, own) = going_on("$(id)");
        let (resumed, anew) = own.split_once("; if ").unwrap();
        assert!(resumed.ends_with(&format!("claude --resume {}; left=$?", Uuid::nil())));
        assert!(anew.contains(&format!("claude --session-id {} -- \"$1\"", Uuid::nil())));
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
