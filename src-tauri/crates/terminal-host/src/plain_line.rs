//! The line that starts an agent as the person has it, with their message and nothing of Atlas's.

use std::path::Path;

use agent_talk::program::{MessageOption, PlainAgent};

use crate::agent_line::{
    AgentLine, BEFORE, FIRST_MESSAGE, Then, afterwards, is_carried, line_shell, not_there,
    runs_or_ends, takes_the_message,
};
use crate::agent_marks::AgentMarks;
use crate::{PlainStart, Refusal};

pub(crate) fn plain_line(
    account_shell: &Path,
    agent: &PlainAgent,
    start: &PlainStart,
    marks: &AgentMarks,
) -> Result<AgentLine, Refusal> {
    let PlainStart {
        session,
        goes_on,
        message,
    } = start;
    is_carried(message)?;
    let has_message = !message.trim().is_empty();
    let mut call = vec![agent.command.to_owned()];
    call.extend(agent.arguments(&session.to_string(), *goes_on));
    if has_message {
        call.push(match agent.first_message {
            MessageOption::Behind(option) => format!(r#"{option} "$1""#),
            MessageOption::Joined(option) => format!(r#"{option}"$1""#),
        });
    }
    let knows = format!("command -v {} >/dev/null 2>&1", agent.command);
    Ok(AgentLine {
        shell: line_shell(account_shell),
        line: format!(
            "{BEFORE}; {knows}; atlas_knew=$?; {}; {}{}; atlas_left=$?; {}; {}",
            runs_or_ends(marks),
            takes_the_message(has_message),
            call.join(" "),
            not_there(&knows),
            afterwards(marks, agent.name, Then::TheirShell),
        ),
        variable: has_message.then(|| (FIRST_MESSAGE, message.into())),
    })
}

#[cfg(test)]
mod tests {
    use agent_programs::plain_agent;
    use uuid::Uuid;

    use super::*;
    use crate::LONGEST_FIRST_MESSAGE;

    fn told(id: &str, goes_on: bool, message: &str) -> Result<AgentLine, Refusal> {
        let start = PlainStart {
            session: Uuid::nil(),
            goes_on,
            message: message.into(),
        };
        let agent = plain_agent(id).unwrap();
        plain_line(Path::new("/bin/zsh"), agent, &start, &AgentMarks::new())
    }

    #[test]
    fn the_message_is_in_the_variable_and_never_in_the_line() {
        let message = "\"; touch /tmp/x; echo $(id) `id`";
        for (id, call) in [
            (
                "copilot",
                r#"copilot --session-id 00000000-0000-0000-0000-000000000000 --interactive="$1";"#,
            ),
            (
                "opencode",
                r#"opencode --standalone --session ses_00000000-0000-0000-0000-000000000000 --prompt="$1";"#,
            ),
            ("antigravity", r#"agy -i "$1";"#),
        ] {
            let line = told(id, false, message).unwrap();
            assert!(line.line.contains(call), "{}", line.line);
            assert!(!line.line.contains("touch"));
            assert_eq!(line.variable.unwrap().1, message);
        }
    }

    #[test]
    fn a_start_without_words_hands_over_none() {
        let line = told("antigravity", true, " \n").unwrap();
        assert!(line.line.contains("agy --continue;"));
        assert!(!line.line.contains("$1") && line.variable.is_none());
    }

    #[test]
    fn a_message_no_program_can_be_started_with_is_refused() {
        let long = "x".repeat(LONGEST_FIRST_MESSAGE + 1);
        for message in ["a\0b", &long] {
            let refused = told("copilot", false, message);
            assert!(matches!(refused, Err(Refusal::MessageNotCarried)));
        }
    }
}
