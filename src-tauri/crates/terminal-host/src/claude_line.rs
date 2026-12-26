//! The one line that starts Claude Code. Nothing of the person's is in it: their message waits in a
//! variable, and a session's id is a [`Uuid`](uuid::Uuid), which holds no letter a shell reads.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use uuid::Uuid;

use crate::account::SYSTEM_SHELL;
use crate::agent_marks::{AgentMarks, PAUSED};
use crate::hand_over::{OPTION, decides};
use crate::opening::{ClaudeStart, LONGEST_FIRST_MESSAGE, Refusal};
use crate::own_claude::ON_THE_PATH;

pub(crate) const FIRST_MESSAGE: &str = "ATLAS_FIRST";

/// Which folder Claude Code keeps an account in.
const ACCOUNT_FOLDER: &str = "CLAUDE_CONFIG_DIR";

/// The folder of the chosen account. The line takes it into a variable of its own and sets it again for the
/// shell the person has after Claude Code: a startup file may name another.
const CHOSEN_FOLDER: &str = "ATLAS_ACCOUNT";
pub(crate) const TAKE_CHOSEN_FOLDER: &str = r#"atlas_account=$ATLAS_ACCOUNT; unset ATLAS_ACCOUNT; export CLAUDE_CONFIG_DIR="$atlas_account""#;

/// Claude Code on the chosen account: the program on the search path with its folder named at the call,
/// so no alias, no function and no exported variable of the person's has a say, nor their options. An
/// alias takes the place of a word only where nothing of it is quoted. What Atlas asks who is signed in
/// is called the same way.
pub(crate) const CLAUDE_ON_AN_ACCOUNT: &str =
    r#"'/usr/bin/env' CLAUDE_CONFIG_DIR="$atlas_account" 'claude'"#;

pub(crate) struct ClaudeLine {
    pub(crate) shell: PathBuf,
    pub(crate) line: String,
    pub(crate) variable: Option<(&'static str, OsString)>,
}

/// What a shell gets for `account`. A shell that `runs_a_line` gets the folder twice, as the line sets
/// it again after the startup files.
pub(crate) fn account_variables(
    account: Option<&Path>,
    runs_a_line: bool,
) -> Vec<(&'static str, OsString)> {
    let Some(folder) = account.map(Path::as_os_str) else {
        return Vec::new();
    };
    let names = [Some(ACCOUNT_FOLDER), runs_a_line.then_some(CHOSEN_FOLDER)];
    let names = names.into_iter().flatten();
    names.map(|name| (name, folder.to_owned())).collect()
}

/// The options a startup file set hold in the line too, so an ended Claude Code must not end the
/// shell, and Ctrl+C while it loads must not end the line.
pub(crate) const BEFORE: &str =
    r#"set +e; [ -z "${ZSH_VERSION-}" ] || unsetopt err_return; trap : INT"#;

/// Claude Code left with the status of a refusal. One that was paused, stopped or killed had begun.
const REFUSED: &str = "[ $atlas_left -eq 1 ]";

/// A refusal in the first minute. Claude Code 2.1.358 refuses in 0.3 s, but only after "Trust this
/// folder?", which a stuck conversation mostly ended at and a person needs time to read. A person's
/// own `claude` may leave with 1 after a long good conversation, and nothing may begin then. A wrong
/// guess costs an empty spare, or one more Continue. The shell compares, since zsh may count
/// `SECONDS` in fractions, which `[` does not read.
const REFUSED_EARLY: &str = "[ $atlas_left -eq 1 ] && [ $((SECONDS - atlas_from < 60)) -eq 1 ]";

/// 127 says that no Claude Code was started, so a `claude` that is there and leaves with it says 126,
/// as one does that was paused before. An update may take it away or bring it while the line runs, so
/// the shell must have known none before and after.
fn not_there(knows: &str) -> String {
    format!("[ $atlas_left -eq 127 ] && {{ [ $atlas_knew -eq 0 ] || {knows}; }} && atlas_left=126")
}

/// Runs `claude` where the one before it ran and left so, and takes over its status.
fn and_after(left_so: &str, mark: &str, claude: &str) -> String {
    format!(
        "[ $atlas_go -eq 0 ] && {left_so}; atlas_go=$?; [ $atlas_go -eq 0 ] && {mark}; atlas_from=$SECONDS; [ $atlas_go -eq 0 ] && {claude}; atlas_its=$?; [ $atlas_go -eq 0 ] && atlas_left=$atlas_its"
    )
}

pub(crate) fn claude_line(
    account_shell: &Path,
    start: &ClaudeStart,
    has_account: bool,
    hands_over: bool,
    marks: &AgentMarks,
) -> Result<ClaudeLine, Refusal> {
    let message = match start {
        ClaudeStart::First { message, .. } | ClaudeStart::Continue { message, .. } => {
            message.as_str()
        }
        ClaudeStart::ContinueOrSpare { .. } => "",
    };
    if message.len() > LONGEST_FIRST_MESSAGE || message.contains('\0') {
        return Err(Refusal::MessageNotCarried);
    }
    let has_message = !message.trim().is_empty();
    let (claude, knows) = if has_account {
        (
            CLAUDE_ON_AN_ACCOUNT,
            format!("{ON_THE_PATH} >/dev/null 2>&1"),
        )
    } else {
        ("claude", "command -v claude >/dev/null 2>&1".to_owned())
    };
    let (decides, option) = if hands_over {
        (decides(has_account), OPTION)
    } else {
        (String::new(), "")
    };
    let begin = |session: &Uuid| {
        let message = if has_message { " -- \"$1\"" } else { "" };
        format!("{claude} --session-id {session}{option}{message}")
    };
    let go_on = |session: &Uuid| format!("{claude} --resume {session}{option}");
    let runs = match start {
        ClaudeStart::First { session, .. } => format!("{}; atlas_left=$?", begin(session)),
        ClaudeStart::Continue { session, .. } => format!(
            "atlas_go=0; {}; atlas_left=$?; {}",
            go_on(session),
            and_after(REFUSED, &marks.begins_anew(), &begin(session))
        ),
        ClaudeStart::ContinueOrSpare { session, spare } => format!(
            "atlas_go=0; atlas_from=$SECONDS; {}; atlas_left=$?; {}; {}",
            go_on(session),
            and_after(REFUSED_EARLY, &marks.turns_to_the_spare(), &go_on(spare)),
            and_after(REFUSED_EARLY, &marks.begins_anew(), &begin(spare))
        ),
    };
    let taken = if has_message {
        // No option of a shell exports a positional parameter to all it starts.
        format!("set -- \"${FIRST_MESSAGE}\"; unset {FIRST_MESSAGE}; ")
    } else {
        String::new()
    };
    let account = if has_account {
        format!("{TAKE_CHOSEN_FOLDER}; ")
    } else {
        String::new()
    };
    Ok(ClaudeLine {
        shell: line_shell(account_shell),
        line: format!(
            "{BEFORE}; {knows}; atlas_knew=$?; {}; {account}{decides}{taken}{runs}; {}; {}",
            marks.runs(),
            not_there(&knows),
            afterwards(marks, Then::TheirShell)
        ),
        variable: has_message.then_some((FIRST_MESSAGE, message.into())),
    })
}

/// What the terminal is for once Claude Code left.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Then {
    /// As when the person had started it there themselves.
    TheirShell,
    /// It was opened for Claude Code alone and ends with it. A pause is taken back at once, as there is no
    /// shell to be beside it in.
    TheEnd,
}

/// What follows Claude Code, which left with `$atlas_left`, in the same terminal. When it ends the
/// person is in their own shell, as when they start it themselves. Ctrl+Z pauses it ([`PAUSED`]
/// has the two stops), and a line given to a shell runs on after a pause, so that shell says how to go
/// back, against Claude Code's own advice of `fg`, which knows no job in the shell the person has now.
/// A `fg` of this line's takes them there. `SHLVL` starts anew, or a prompt that shows it would count this
/// line's shell.
///
/// `claude` stands at the top level of the line, outside every `if`, loop and `eval`: paused inside
/// one, zsh stops the whole line with it or loses its status. `fg` stands outside a loop for bash,
/// which leaves the loop at the second pause; here each step chooses the text of the next.
pub(crate) fn afterwards(marks: &AgentMarks, then: Then) -> String {
    let (runs, left) = (marks.runs(), marks.left("$atlas_left"));
    let [by_key, from_outside] = PAUSED;
    let (beside, last) = match then {
        Then::TheirShell => (
            r#"printf "\n%s\n" "Claude Code is paused. Type exit to go back to it: fg does not reach it from here."; SHLVL=0 "$SHELL" -l; "#,
            r#"; SHLVL=0 "$SHELL" -l"#,
        ),
        Then::TheEnd => ("", ""),
    };
    format!(
        r#"atlas_look='{left}; if [ $atlas_left -eq {from_outside} ] || [ $atlas_left -eq {by_key} ]; then atlas_next=$atlas_back; else atlas_next=:; fi; eval "$atlas_next"'; atlas_back='{beside}{runs}; fg; atlas_left=$?; [ $atlas_left -eq 127 ] && atlas_left=126; eval "$atlas_look"'; eval "$atlas_look"{last}"#
    )
}

/// The person's own shell when it reads the line, so what their files say of `claude` holds.
pub(crate) fn line_shell(account_shell: &Path) -> PathBuf {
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
    use super::*;

    fn told(start: &ClaudeStart) -> Result<(ClaudeLine, String), Refusal> {
        let marks = AgentMarks::new();
        let told = claude_line(Path::new("/bin/zsh"), start, false, false, &marks)?;
        let knows = "command -v claude >/dev/null 2>&1";
        let before = format!("{BEFORE}; {knows}; atlas_knew=$?; {}; ", marks.runs());
        let own = told.line.strip_prefix(&before);
        let after = format!(
            "{}; {}",
            not_there(knows),
            afterwards(&marks, Then::TheirShell)
        );
        let own = own.and_then(|own| own.strip_suffix(&after));
        let own = own.expect("it stands between the two").to_string();
        Ok((told, own))
    }

    /// The line, and the part of it that is its own.
    fn first(message: &str) -> Result<(ClaudeLine, String), Refusal> {
        let (session, message) = (Uuid::nil(), message.into());
        told(&ClaudeStart::First { session, message })
    }

    fn going_on(message: &str) -> (ClaudeLine, String) {
        let (session, message) = (Uuid::nil(), message.into());
        told(&ClaudeStart::Continue { session, message }).unwrap()
    }

    #[test]
    fn the_message_is_in_the_variable_and_never_in_the_line() {
        let (told, own) = first("\"; touch /tmp/x; echo $(id) `id`").unwrap();
        assert_eq!(
            own,
            format!(
                "set -- \"$ATLAS_FIRST\"; unset ATLAS_FIRST; claude --session-id {} -- \"$1\"; atlas_left=$?; ",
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
        let (resumed, anew) = own
            .split_once("; [ $atlas_go -eq 0 ] && [ $atlas_left -eq 1 ]; ")
            .unwrap();
        assert!(resumed.ends_with(&format!("claude --resume {}; atlas_left=$?", Uuid::nil())));
        assert!(anew.contains(&format!("claude --session-id {} -- \"$1\"", Uuid::nil())));
        assert_eq!(on.variable.unwrap().1, "$(id)");
    }

    #[test]
    fn a_message_no_program_can_be_started_with_is_refused() {
        assert!(matches!(first("a\0b"), Err(Refusal::MessageNotCarried)));
        let long = "x".repeat(LONGEST_FIRST_MESSAGE + 1);
        assert!(matches!(first(&long), Err(Refusal::MessageNotCarried)));
        assert!(first(&"x".repeat(LONGEST_FIRST_MESSAGE)).is_ok());
    }

    #[test]
    fn a_shell_of_another_kind_leaves_the_line_to_the_system_s() {
        let read_by = |shell: &str| line_shell(Path::new(shell));
        for own in ["/bin/zsh", "/bin/bash", "/opt/homebrew/bin/bash"] {
            assert_eq!(read_by(own), Path::new(own));
        }
        for other in ["/opt/homebrew/bin/fish", "/bin/tcsh", "/bin/sh", "/opt/nu"] {
            assert_eq!(read_by(other), Path::new(SYSTEM_SHELL));
        }
    }
}
