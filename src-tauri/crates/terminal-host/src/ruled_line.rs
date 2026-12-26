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
use crate::ruled_run::{Mode, OwnSettings, RuledRun, RuledStart, Tools};

/// What the line leaves with where `claude` is no plain call of Claude Code.
pub(crate) const WRAPPED: u8 = 122;
/// What a shell leaves with that knows no such program.
pub(crate) const NO_PROGRAM: u8 = 127;

/// The program with two settings of Git that hold for all it runs: `git status` and `git diff` write the
/// index otherwise, and an index that is written runs a hook of the repository's. A plain lookup goes without a
/// question only because of them. What the person names in the same way stays.
const CLAUDE: &str = r"'/usr/bin/env' GIT_OPTIONAL_LOCKS=0 GIT_CONFIG_COUNT=$((atlas_many + 1)) GIT_CONFIG_KEY_$atlas_many=diff.autoRefreshIndex GIT_CONFIG_VALUE_$atlas_many=false 'claude'";
const COUNTS_GIT_SETTINGS: &str =
    r"atlas_many=${GIT_CONFIG_COUNT:-0}; case $atlas_many in (*[!0-9]*) atlas_many=0 ;; esac";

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
    let word_runs = what_the_word_runs();
    Ok(ClaudeLine {
        shell: line_shell(account_shell),
        line: format!(
            r#"{BEFORE}; atlas_run=${{{SETTINGS}%/*}}; unset {SETTINGS}; set -- "${FIRST_MESSAGE}"; unset {FIRST_MESSAGE}; {COUNTS_GIT_SETTINGS}; atlas_go=0; [ "{word_runs}" = {CLAUDE_ITSELF} ] || atlas_go={WRAPPED}; [ $atlas_go -ne 0 ] || {ON_THE_PATH} >/dev/null 2>&1 || atlas_go={NO_PROGRAM}; [ $atlas_go -eq 0 ] && {}; [ $atlas_go -eq 0 ] && {CLAUDE}{options} -- "$1"; atlas_left=$?; case $atlas_left in ({WRAPPED}|{NO_PROGRAM}) atlas_left=126 ;; esac; [ $atlas_go -eq 0 ] || atlas_left=$atlas_go; {}"#,
            marks.runs(),
            afterwards(marks, Then::TheEnd),
        ),
        variable: Some((FIRST_MESSAGE, message.into())),
    })
}

/// The settings come last, so that no list of another option takes in what follows.
fn options(run: &RuledRun) -> String {
    let mut options = match &run.start {
        RuledStart::Anew(session) => format!(" --session-id {session}"),
        RuledStart::GoesOn(session) => format!(" --resume {}", session.as_str()),
    };
    options.push_str(match run.mode {
        Mode::Asks => " --permission-mode default",
        Mode::Plans => " --permission-mode plan",
    });
    if let Some(model) = &run.model {
        options.push_str(&format!(" --model '{}'", model.as_str()));
    }
    if run.tools == Tools::None {
        options.push_str(r#" --tools "" --disallowedTools "mcp__*""#);
    }
    // Not proven with the real one: a test by hand shows whether it takes an empty list for none.
    if run.settings == OwnSettings::AreLeftOut {
        options.push_str(r#" --setting-sources """#);
    }
    if run.instructions.is_some() {
        options.push_str(&format!(
            r#" --append-system-prompt-file "$atlas_run/{INSTRUCTIONS_FILE}""#
        ));
    }
    options.push_str(&format!(
        r#" --strict-mcp-config --mcp-config "$atlas_run/{SERVERS_FILE}" --settings="$atlas_run/settings.json""#
    ));
    options
}

#[cfg(test)]
mod tests;
