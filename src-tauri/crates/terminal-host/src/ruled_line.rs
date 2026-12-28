//! The one line that starts an agent for a [`RuledRun`]. As in [`crate::agent_line`], nothing of the
//! person's is in it.
//!
//! It runs the program of the search path past every alias and function, so nothing of theirs takes the
//! place of a rule. On the terminal's own account none is started where what they call by its name is more than
//! that program, and the line says so by the status it leaves with: another account or another program would
//! open than the person knows. One of the list is named by its folder, so there only the program itself counts.

use std::io::ErrorKind;
use std::path::Path;

use agent_talk::program::{Called, OnAccount, RULED_FOLDER, on_the_path};

use crate::agent_line::{
    AgentLine, BEFORE, FIRST_MESSAGE, Then, afterwards, line_shell, named_folder, runs_or_ends,
    take_chosen_folder,
};
use crate::agent_marks::AgentMarks;
use crate::hand_over::SETTINGS;
use crate::opening::{LONGEST_FIRST_MESSAGE, Refusal};
use crate::ruled_run::{NO_PROGRAM, RuledRun, RuledStart, WRAPPED};

pub(crate) fn ruled_line(
    account_shell: &Path,
    run: &RuledRun,
    on: OnAccount,
    marks: &AgentMarks,
) -> Result<AgentLine, Refusal> {
    let message = run.message.as_deref().unwrap_or_default();
    if message.len() > LONGEST_FIRST_MESSAGE || message.contains('\0') {
        return Err(Refusal::MessageNotCarried);
    }
    let of_the_call = run.message_of_the_call();
    let first = of_the_call.map_or("", |_| r#" -- "$1""#);
    let starts = match &run.start {
        RuledStart::Anew(session) => run.program.begins(&session.to_string()),
        RuledStart::GoesOn(session) => run.program.goes_on(session.as_str()),
    };
    let of_the_list = run
        .program
        .account_variable()
        .filter(|_| on == OnAccount::OfTheList);
    let called = of_the_list.map_or(Called::PastTheirWord, |_| Called::OnAnAccount);
    let is_itself = run.program.is_itself(called);
    let account = of_the_list.map(|variable| format!("{}; ", take_chosen_folder(variable)));
    let account = account.unwrap_or_default();
    let on_the_path = on_the_path(run.program.command());
    let cannot_be_held = || Refusal::NotStarted(ErrorKind::Unsupported.into());
    let call = run.program.ruled_call(&run.words(&starts));
    let call = call.ok_or_else(cannot_be_held)?.in_a_line(of_the_list);
    let names_the_folder = named_folder(run.program, &format!("${RULED_FOLDER}"));
    Ok(AgentLine {
        shell: line_shell(account_shell),
        line: format!(
            r#"{BEFORE}; {RULED_FOLDER}=${{{SETTINGS}%/*}}; unset {SETTINGS}; {account}{names_the_folder}set -- "${FIRST_MESSAGE}"; unset {FIRST_MESSAGE}; atlas_go=0; {is_itself} || atlas_go={WRAPPED}; [ $atlas_go -ne 0 ] || {on_the_path} >/dev/null 2>&1 || atlas_go={NO_PROGRAM}; [ $atlas_go -ne 0 ] || {{ {}; }}; [ $atlas_go -eq 0 ] && {call}{first}; atlas_left=$?; case $atlas_left in ({WRAPPED}|{NO_PROGRAM}) atlas_left=126 ;; esac; [ $atlas_go -eq 0 ] || atlas_left=$atlas_go; {}"#,
            runs_or_ends(marks),
            afterwards(marks, run.program.name(), Then::TheEnd),
        ),
        variable: of_the_call.map(|message| (FIRST_MESSAGE, message.into())),
    })
}

#[cfg(test)]
mod tests;
