//! The one line that starts an agent for a [`RuledRun`]. As in [`crate::agent_line`], nothing of the
//! person's is in it.
//!
//! It runs the program of the search path past every alias and function, so nothing of theirs takes the
//! place of a rule. Where what they call by its name is more than that program, none is started and the line
//! says so by the status it leaves with: another account or another program would open than the person knows.

use std::io::ErrorKind;
use std::path::Path;

use agent_talk::program::{Called, RULED_FOLDER, on_the_path};

use crate::agent_line::{
    AgentLine, BEFORE, FIRST_MESSAGE, Then, afterwards, line_shell, named_folder, runs_or_ends,
};
use crate::agent_marks::AgentMarks;
use crate::hand_over::SETTINGS;
use crate::opening::{LONGEST_FIRST_MESSAGE, Refusal};
use crate::ruled_run::{RuledRun, RuledStart};

/// What the line leaves with where the word is no plain call of the program.
pub(crate) const WRAPPED: u8 = 122;
/// What a shell leaves with that knows no such program.
pub(crate) const NO_PROGRAM: u8 = 127;

pub(crate) fn ruled_line(
    account_shell: &Path,
    run: &RuledRun,
    marks: &AgentMarks,
) -> Result<AgentLine, Refusal> {
    let message = run.message.as_str();
    if message.len() > LONGEST_FIRST_MESSAGE || message.contains('\0') {
        return Err(Refusal::MessageNotCarried);
    }
    let is_typed_later = run.waits_to_be_heard();
    let first = if is_typed_later { "" } else { r#" -- "$1""# };
    let starts = match &run.start {
        RuledStart::Anew(session) => run.program.begins(&session.to_string()),
        RuledStart::GoesOn(session) => run.program.goes_on(session.as_str()),
    };
    let is_itself = run.program.is_itself(Called::PastTheirWord);
    let on_the_path = on_the_path(run.program.command());
    let cannot_be_held = || Refusal::NotStarted(ErrorKind::Unsupported.into());
    let call = run.program.ruled_call(&run.words(&starts));
    let call = call.ok_or_else(cannot_be_held)?;
    let names_the_folder = named_folder(run.program, &format!("${RULED_FOLDER}"));
    Ok(AgentLine {
        shell: line_shell(account_shell),
        line: format!(
            r#"{BEFORE}; {RULED_FOLDER}=${{{SETTINGS}%/*}}; unset {SETTINGS}; {names_the_folder}set -- "${FIRST_MESSAGE}"; unset {FIRST_MESSAGE}; atlas_go=0; {is_itself} || atlas_go={WRAPPED}; [ $atlas_go -ne 0 ] || {on_the_path} >/dev/null 2>&1 || atlas_go={NO_PROGRAM}; [ $atlas_go -ne 0 ] || {{ {}; }}; [ $atlas_go -eq 0 ] && {call}{first}; atlas_left=$?; case $atlas_left in ({WRAPPED}|{NO_PROGRAM}) atlas_left=126 ;; esac; [ $atlas_go -eq 0 ] || atlas_left=$atlas_go; {}"#,
            runs_or_ends(marks),
            afterwards(marks, run.program.name(), Then::TheEnd),
        ),
        variable: (!is_typed_later).then(|| (FIRST_MESSAGE, message.into())),
    })
}

#[cfg(test)]
mod tests;
