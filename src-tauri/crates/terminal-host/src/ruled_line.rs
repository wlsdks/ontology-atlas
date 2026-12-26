//! The one line that starts Claude Code for a [`RuledRun`]. As in [`crate::claude_line`], nothing of the
//! person's is in it.
//!
//! It runs the program of the search path past every alias and function, so nothing of theirs takes the
//! place of a rule. Where what they call `claude` is more than that program, none is started and the line
//! says so by the status it leaves with: another account or another program would open than the person knows.

use std::path::Path;

use crate::agent_marks::AgentMarks;
use crate::claude_line::{BEFORE, ClaudeLine, FIRST_MESSAGE, Then, afterwards, line_shell};
use crate::hand_over::{INSTRUCTIONS_FILE, SERVERS_FILE, SETTINGS};
use crate::opening::{LONGEST_FIRST_MESSAGE, Refusal};
use crate::own_claude::{CLAUDE_ITSELF, ON_THE_PATH, what_the_word_runs};
use crate::ruled_run::{Attaches, Mode, RuledRun, RuledStart, Settings, Tools};

/// What the line leaves with where `claude` is no plain call of Claude Code.
pub(crate) const WRAPPED: u8 = 122;
/// What a shell leaves with that knows no such program.
pub(crate) const NO_PROGRAM: u8 = 127;

const CLAUDE: &str = "'/usr/bin/env' 'claude'";
const CLAUDE_ATTACHING_NOTHING: &str = "'/usr/bin/env' CLAUDE_CODE_DISABLE_ATTACHMENTS=1 'claude'";
/// Without a tool it answers from the message alone and leaves nothing behind: it opens no file that an
/// `@path` in the message names, reads no notes for the agent, and writes no record of what was said.
const CLAUDE_ALONE: &str = "'/usr/bin/env' CLAUDE_CODE_DISABLE_ATTACHMENTS=1 CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 CLAUDE_CODE_SKIP_PROMPT_HISTORY=1 'claude'";

pub(crate) fn ruled_line(
    account_shell: &Path,
    run: &RuledRun,
    marks: &AgentMarks,
) -> Result<ClaudeLine, Refusal> {
    let message = run.message.as_str();
    if message.len() > LONGEST_FIRST_MESSAGE || message.contains('\0') {
        return Err(Refusal::MessageNotCarried);
    }
    let options = options(run);
    let claude = match (run.tools, run.attaches) {
        (Tools::TheUsual, Attaches::WhatIsNamed) => CLAUDE,
        (Tools::TheUsual, Attaches::Nothing) => CLAUDE_ATTACHING_NOTHING,
        (Tools::None, _) => CLAUDE_ALONE,
    };
    let is_typed_later = run.waits_to_be_heard();
    let first = if is_typed_later { "" } else { r#" -- "$1""# };
    let word_runs = what_the_word_runs();
    Ok(ClaudeLine {
        shell: line_shell(account_shell),
        line: format!(
            r#"{BEFORE}; atlas_run=${{{SETTINGS}%/*}}; unset {SETTINGS}; set -- "${FIRST_MESSAGE}"; unset {FIRST_MESSAGE}; atlas_go=0; [ "{word_runs}" = {CLAUDE_ITSELF} ] || atlas_go={WRAPPED}; [ $atlas_go -ne 0 ] || {ON_THE_PATH} >/dev/null 2>&1 || atlas_go={NO_PROGRAM}; [ $atlas_go -eq 0 ] && {}; [ $atlas_go -eq 0 ] && {claude}{options}{first}; atlas_left=$?; case $atlas_left in ({WRAPPED}|{NO_PROGRAM}) atlas_left=126 ;; esac; [ $atlas_go -eq 0 ] || atlas_left=$atlas_go; {}"#,
            marks.runs(),
            afterwards(marks, Then::TheEnd),
        ),
        variable: (!is_typed_later).then(|| (FIRST_MESSAGE, message.into())),
    })
}

/// The settings come last, so that no list of another option takes in what follows.
fn options(run: &RuledRun) -> String {
    let mut options = match &run.start {
        RuledStart::Anew(session) => format!(" --session-id {session}"),
        RuledStart::GoesOn(session) => format!(" --resume {}", session.as_str()),
    };
    options.push_str(match run.mode {
        Mode::ThePersons => "",
        Mode::Asks => " --permission-mode default",
        Mode::AcceptsEdits => " --permission-mode acceptEdits",
        Mode::Plans => " --permission-mode plan",
        Mode::Auto => " --permission-mode auto",
    });
    if let Some(model) = &run.model {
        options.push_str(&format!(" --model '{}'", model.as_str()));
    }
    if run.settings == Settings::TheRulesAlone {
        options.push_str(r#" --setting-sources """#);
    }
    if run.tools == Tools::None {
        options.push_str(r#" --tools "" --strict-mcp-config --disable-slash-commands --disallowedTools "mcp__*""#);
    }
    if run.instructions.is_some() {
        options.push_str(&format!(
            r#" --append-system-prompt-file "$atlas_run/{INSTRUCTIONS_FILE}""#
        ));
    }
    options.push_str(&format!(
        r#" --mcp-config "$atlas_run/{SERVERS_FILE}" --settings="$atlas_run/settings.json""#
    ));
    options
}

#[cfg(test)]
mod tests;
