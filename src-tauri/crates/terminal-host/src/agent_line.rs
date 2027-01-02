//! The one line that starts an agent. Nothing of the person's is in it: their message waits in a
//! variable, and a session's id is a [`Uuid`](uuid::Uuid), which holds no letter a shell reads.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use agent_talk::program::{
    Called, ModelName, ON_THE_ACCOUNT, OnAccount, SETTINGS_OF_THE_LINE, TalkProgram, on_the_path,
};
use uuid::Uuid;

use crate::account::SYSTEM_SHELL;
use crate::agent_marks::{AgentMarks, PAUSED};
use crate::hand_over::SETTINGS;
use crate::opening::{AccountFolder, LONGEST_FIRST_MESSAGE, Refusal, TalkStart};

pub(crate) const FIRST_MESSAGE: &str = "ATLAS_FIRST";

/// The folder of the chosen account. The line takes it into a variable of its own and sets it again for the
/// shell the person has after the agent: a startup file may name another.
const CHOSEN_FOLDER: &str = "ATLAS_ACCOUNT";

pub(crate) fn take_chosen_folder(variable: &str) -> String {
    format!(
        r#"{ON_THE_ACCOUNT}=${CHOSEN_FOLDER}; unset {CHOSEN_FOLDER}; export {variable}="${ON_THE_ACCOUNT}""#
    )
}

/// The program on the chosen account: that of the search path with its folder named at the call, so no
/// alias, no function and no exported variable of the person's has a say, nor their options. An alias takes
/// the place of a word only where nothing of it is quoted. What Atlas asks who is signed in is called the
/// same way.
pub(crate) fn on_an_account(command: &str, variable: &str) -> String {
    format!(r#"'/usr/bin/env' {variable}="${ON_THE_ACCOUNT}" '{command}'"#)
}

pub(crate) struct AgentLine {
    pub(crate) shell: PathBuf,
    pub(crate) line: String,
    pub(crate) variable: Option<(&'static str, OsString)>,
}

/// What a shell gets for `account`. A shell that `runs_a_line` gets the folder twice, as the line sets
/// it again after the startup files.
pub(crate) fn account_variables(
    account: Option<&AccountFolder>,
    runs_a_line: bool,
) -> Vec<(&'static str, OsString)> {
    let Some((variable, folder)) =
        account.and_then(|one| Some((one.of.account_variable()?, one.folder.as_os_str())))
    else {
        return Vec::new();
    };
    let names = [Some(variable), runs_a_line.then_some(CHOSEN_FOLDER)];
    let names = names.into_iter().flatten();
    names.map(|name| (name, folder.to_owned())).collect()
}

/// The options a startup file set hold in the line too, so an ended agent must not end the
/// shell, and Ctrl+C while it loads must not end the line. A hang-up must: a line that went on past the
/// close of its terminal would start a shell there, which waits for that terminal for good.
pub(crate) const BEFORE: &str =
    r#"set +e; [ -z "${ZSH_VERSION-}" ] || unsetopt err_return; trap - HUP TERM; trap : INT"#;

/// Tells that the agent runs, or ends the line where the terminal was closed while a startup file ignored
/// the hang-up. Only a write tells: `[ -t 0 ]` says yes of a closed one. A write to an open terminal may
/// fail as well, broken off by a signal or on one that a program left without waiting, so it is made
/// again for half a second.
pub(crate) fn runs_or_ends(marks: &AgentMarks) -> String {
    format!(
        "for atlas_try in 1 2 3 4 5 6 7 8 9 10 closed; do [ $atlas_try != closed ] || exit; {} 2>/dev/null && break; /bin/sleep 0.05; done",
        marks.runs()
    )
}

/// The agent left with the status of a refusal. One that was paused, stopped or killed had begun.
fn refused(status: u8) -> String {
    format!("[ $atlas_left -eq {status} ]")
}

/// A refusal in the first minute. It comes at once, but only after "Trust this folder?", which a stuck
/// conversation mostly ended at and a person needs time to read. A person's own program of that name may
/// leave with the same status after a long good conversation, and nothing may begin then. A wrong guess
/// costs an empty spare, or one more Continue. The shell compares, since zsh may count `SECONDS` in
/// fractions, which `[` does not read.
fn refused_early(status: u8) -> String {
    format!(
        "{} && [ $((SECONDS - atlas_from < 60)) -eq 1 ]",
        refused(status)
    )
}

/// 127 says that no agent was started, so one that is there and leaves with it says 126,
/// as one does that was paused before. An update may take it away or bring it while the line runs, so
/// the shell must have known none before and after.
pub(crate) fn not_there(knows: &str) -> String {
    format!("[ $atlas_left -eq 127 ] && {{ [ $atlas_knew -eq 0 ] || {knows}; }} && atlas_left=126")
}

/// Runs `call` where the one before it ran and left so, and takes over its status.
fn and_after(left_so: &str, mark: &str, call: &str) -> String {
    format!(
        "[ $atlas_go -eq 0 ] && {left_so}; atlas_go=$?; [ $atlas_go -eq 0 ] && {mark}; atlas_from=$SECONDS; [ $atlas_go -eq 0 ] && {call}; atlas_its=$?; [ $atlas_go -eq 0 ] && atlas_left=$atlas_its"
    )
}

/// Finds the settings of the run for its call, and only where the program itself opens. Of two settings it takes
/// the last, so one the person brings would be lost, and what it forbids with it. On the terminal's own
/// account no startup file may have named a folder either, whose status line Atlas did not read.
fn decides(program: &dyn TalkProgram, called: Called) -> String {
    let is_itself = program.is_itself(called);
    let names_the_folder = named_folder(program, &format!("${{{SETTINGS_OF_THE_LINE}%/*}}"));
    format!(
        "{SETTINGS_OF_THE_LINE}=; {is_itself} && {SETTINGS_OF_THE_LINE}=${SETTINGS}; unset {SETTINGS}; {names_the_folder}"
    )
}

/// Tells the program, and with it its hooks, the `folder` of the run, where it takes that from a variable.
pub(crate) fn named_folder(program: &dyn TalkProgram, folder: &str) -> String {
    let variable = program.names_the_folder_in();
    variable.map_or_default(|variable| format!(r#"export {variable}="{folder}"; "#))
}

/// Whether what `call` starts says that it is of the version `since` or a later one.
fn is_since(call: &str, since: [u16; 3]) -> String {
    let [major, minor, patch] = since;
    format!(
        r"{call} --version </dev/null 2>/dev/null | command awk -F'[^0-9]+' 'NR == 1 {{ is = $1 > {major} || ($1 == {major} && ($2 > {minor} || ($2 == {minor} && $3 >= {patch}))) }} END {{ exit !is }}'"
    )
}

pub(crate) fn is_carried(message: &str) -> Result<(), Refusal> {
    let is_carried = message.len() <= LONGEST_FIRST_MESSAGE && !message.contains('\0');
    is_carried.then_some(()).ok_or(Refusal::MessageNotCarried)
}

/// Makes the message `$1` of the line. No option of a shell exports a positional parameter to all it starts.
pub(crate) fn takes_the_message(there_is_one: bool) -> String {
    if !there_is_one {
        return String::new();
    }
    format!("set -- \"${FIRST_MESSAGE}\"; unset {FIRST_MESSAGE}; ")
}

/// What the line does with the settings of the run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandsOver {
    Nothing,
    /// The agent starts without them where it may not take them.
    WhereItTakesThem,
    /// It starts with them or not at all.
    OrStartsNothing,
}

pub(crate) fn agent_line(
    account_shell: &Path,
    program: &dyn TalkProgram,
    start: &TalkStart,
    on: OnAccount,
    model: Option<&ModelName>,
    hands_over: HandsOver,
    marks: &AgentMarks,
) -> Result<AgentLine, Refusal> {
    let message = match start {
        TalkStart::First { message, .. }
        | TalkStart::Continue { message, .. }
        | TalkStart::GoOnWith { message, .. } => message.as_str(),
        TalkStart::ContinueOrSpare { .. } => "",
    };
    is_carried(message)?;
    let has_message = !message.trim().is_empty();
    let command = program.command();
    let of_the_list = program
        .account_variable()
        .filter(|_| on == OnAccount::OfTheList);
    let (call, knows, called) = match of_the_list {
        Some(variable) => (
            on_an_account(command, variable),
            format!("{} >/dev/null 2>&1", on_the_path(command)),
            Called::OnAnAccount,
        ),
        None => (
            command.to_owned(),
            format!("command -v {command} >/dev/null 2>&1"),
            Called::ByTheWord,
        ),
    };
    let (decides, option) = if hands_over == HandsOver::Nothing {
        (String::new(), String::new())
    } else {
        (decides(program, called), program.takes_settings())
    };
    let model = model.map_or_default(|model| program.takes_model(model));
    let message_behind_a_mark = if has_message { " -- \"$1\"" } else { "" };
    let begin = |session: &Uuid| {
        format!(
            "{call}{}{model}{option}{message_behind_a_mark}",
            program.begins(&session.to_string())
        )
    };
    let go_on = |session: &Uuid| {
        format!(
            "{call}{}{model}{option}",
            program.goes_on(&session.to_string())
        )
    };
    let status = program.refuses_with();
    let runs = match start {
        TalkStart::First { session, .. } => format!("{}; atlas_left=$?", begin(session)),
        TalkStart::Continue { session, .. } => format!(
            "atlas_go=0; {}; atlas_left=$?; {}",
            go_on(session),
            and_after(&refused(status), &marks.begins_anew(), &begin(session))
        ),
        TalkStart::GoOnWith { session, .. } => {
            format!("{}{message_behind_a_mark}; atlas_left=$?", go_on(session))
        }
        TalkStart::ContinueOrSpare { session, spare } => format!(
            "atlas_go=0; atlas_from=$SECONDS; {}; atlas_left=$?; {}; {}",
            go_on(session),
            and_after(
                &refused_early(status),
                &marks.turns_to_the_spare(),
                &go_on(spare)
            ),
            and_after(&refused_early(status), &marks.begins_anew(), &begin(spare))
        ),
    };
    let taken = takes_the_message(has_message);
    let account = of_the_list.map(|variable| format!("{}; ", take_chosen_folder(variable)));
    let account = account.unwrap_or_default();
    let afterwards = afterwards(marks, program.name(), Then::TheirShell);
    let or_nothing = if hands_over == HandsOver::OrStartsNothing {
        let since = program.leaves_out_since();
        let since = since.map_or_else(|| "false".to_owned(), |since| is_since(&call, since));
        format!(
            r#"{{ [ -n "${SETTINGS_OF_THE_LINE}" ] && {since}; }} || {{ {}; atlas_left=126; {afterwards}; exit; }}; "#,
            marks.takes_no_other_rules()
        )
    } else {
        String::new()
    };
    Ok(AgentLine {
        shell: line_shell(account_shell),
        line: format!(
            "{BEFORE}; {knows}; atlas_knew=$?; {}; {account}{decides}{taken}{or_nothing}{runs}; {}; {afterwards}",
            runs_or_ends(marks),
            not_there(&knows)
        ),
        variable: has_message.then_some((FIRST_MESSAGE, message.into())),
    })
}

/// What the terminal is for once the agent left.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Then {
    /// As when the person had started it there themselves.
    TheirShell,
    /// It was opened for the agent alone and ends with it. A pause is taken back at once, as there is no
    /// shell to be beside it in.
    TheEnd,
}

/// What follows the agent, which left with `$atlas_left`, in the same terminal. When it ends the
/// person is in their own shell, as when they start it themselves. Ctrl+Z pauses it ([`PAUSED`]
/// has the two stops), and a line given to a shell runs on after a pause, so that shell says how to go
/// back, against the program's own advice of `fg`, which knows no job in the shell the person has now.
/// A `fg` of this line's takes them there. `SHLVL` starts anew, or a prompt that shows it would count this
/// line's shell.
///
/// The call stands at the top level of the line, outside every `if`, loop and `eval`: paused inside
/// one, zsh stops the whole line with it or loses its status. `fg` stands outside a loop for bash,
/// which leaves the loop at the second pause; here each step chooses the text of the next.
pub(crate) fn afterwards(marks: &AgentMarks, name: &str, then: Then) -> String {
    let (runs, left) = (marks.runs(), marks.left("$atlas_left"));
    let [by_key, from_outside] = PAUSED;
    let (beside, last) = match then {
        Then::TheirShell => (
            format!(
                r#"printf "\n%s\n" "{name} is paused. Type exit to go back to it: fg does not reach it from here."; SHLVL=0 "$SHELL" -l; "#
            ),
            r#"; SHLVL=0 "$SHELL" -l"#,
        ),
        Then::TheEnd => (String::new(), ""),
    };
    format!(
        r#"atlas_look='{left}; if [ $atlas_left -eq {from_outside} ] || [ $atlas_left -eq {by_key} ]; then atlas_next=$atlas_back; else atlas_next=:; fi; eval "$atlas_next"'; atlas_back='{beside}{runs}; fg; atlas_left=$?; [ $atlas_left -eq 127 ] && atlas_left=126; eval "$atlas_look"'; eval "$atlas_look"{last}"#
    )
}

/// The person's own shell when it reads the line, so what their files say of the word holds.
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
    use agent_programs::ClaudeCode;

    use super::*;

    fn told(start: &TalkStart) -> Result<(AgentLine, String), Refusal> {
        let marks = AgentMarks::new();
        let told = agent_line(
            Path::new("/bin/zsh"),
            &ClaudeCode,
            start,
            OnAccount::TheTerminals,
            None,
            HandsOver::Nothing,
            &marks,
        )?;
        let knows = "command -v claude >/dev/null 2>&1";
        let before = format!(
            "{BEFORE}; {knows}; atlas_knew=$?; {}; ",
            runs_or_ends(&marks)
        );
        let own = told.line.strip_prefix(&before);
        let after = format!(
            "{}; {}",
            not_there(knows),
            afterwards(&marks, "Claude Code", Then::TheirShell)
        );
        let own = own.and_then(|own| own.strip_suffix(&after));
        let own = own.expect("it stands between the two").to_string();
        Ok((told, own))
    }

    /// The line, and the part of it that is its own.
    fn first(message: &str) -> Result<(AgentLine, String), Refusal> {
        let (session, message) = (Uuid::nil(), message.into());
        told(&TalkStart::First { session, message })
    }

    fn going_on(message: &str) -> (AgentLine, String) {
        let (session, message) = (Uuid::nil(), message.into());
        told(&TalkStart::Continue { session, message }).unwrap()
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
    fn a_message_to_go_on_with_begins_no_conversation() {
        let (session, message) = (Uuid::nil(), "$(id)".into());
        let (on, own) = told(&TalkStart::GoOnWith { session, message }).unwrap();
        assert_eq!(
            own,
            format!(
                "set -- \"$ATLAS_FIRST\"; unset ATLAS_FIRST; claude --resume {session} -- \"$1\"; atlas_left=$?; "
            )
        );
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
