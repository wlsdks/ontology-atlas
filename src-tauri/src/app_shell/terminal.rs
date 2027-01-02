//! The page's side of a terminal: it draws one, types in it and ends it by an id that Rust minted.
//! No command names a folder, a program or an argument, and what is drawn or typed is not logged.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use tauri::ipc::{Channel, InvokeResponseBody};
use terminal_host::{Kind, Refusal, Size, State as Life, Terminals};

use crate::coded_error::coded;
use command_pool::run_blocking;

/// `attach` is the number that `terminal_detach` takes. What is held was drawn for `cols` and `rows`.
#[cfg_attr(test, derive(ts_rs::TS))]
#[derive(Serialize)]
pub(crate) struct Attached {
    attach: u32,
    cols: u16,
    rows: u16,
}

/// Sends `output` what is held of the terminal, then what it draws, as raw bytes; an empty message
/// is the program's end.
#[tauri::command]
pub(crate) fn terminal_attach(
    terminals: State<'_, Terminals>,
    id: String,
    output: Channel<InvokeResponseBody>,
) -> Result<Attached, String> {
    let page = move |bytes| output.send(InvokeResponseBody::Raw(bytes)).is_ok();
    let Size { cols, rows } = terminals.size(&id).map_err(told)?;
    let attach = terminals.attach(&id, Arc::new(page)).map_err(told)?;
    Ok(Attached { attach, cols, rows })
}

#[tauri::command]
pub(crate) fn terminal_detach(
    terminals: State<'_, Terminals>,
    id: String,
    attach: u32,
) -> Result<(), String> {
    terminals.detach(&id, attach).map_err(told)
}

/// The page has one on its way at a time, which keeps the order.
#[tauri::command]
pub(crate) async fn terminal_write(
    terminals: State<'_, Terminals>,
    id: String,
    text: String,
) -> Result<(), String> {
    let terminals = terminals.inner().clone();
    run_blocking(move || terminals.write(&id, &text).map_err(told)).await
}

#[tauri::command]
pub(crate) fn terminal_resize(
    terminals: State<'_, Terminals>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let size = Size { cols, rows };
    terminals.resize(&id, size).map_err(told)
}

#[tauri::command]
pub(crate) fn terminal_drawn(
    terminals: State<'_, Terminals>,
    id: String,
    bytes: usize,
) -> Result<(), String> {
    terminals.drawn(&id, bytes).map_err(told)
}

#[tauri::command]
pub(crate) async fn terminal_end(
    terminals: State<'_, Terminals>,
    id: String,
) -> Result<(), String> {
    let terminals = terminals.inner().clone();
    run_blocking(move || {
        warn_of_what_still_runs(terminals.end(&id).map_err(told)?);
        Ok(())
    })
    .await
}

/// Null when it cannot be told, which is no "no".
#[tauri::command]
pub(crate) async fn terminal_runs_program(
    terminals: State<'_, Terminals>,
    id: String,
) -> Result<Option<bool>, String> {
    let terminals = terminals.inner().clone();
    run_blocking(move || terminals.runs_a_program(&id).map_err(told)).await
}

#[derive(Serialize)]
pub(crate) struct ListedTerminal {
    id: String,
    kind: &'static str,
    state: &'static str,
}

#[tauri::command]
pub(crate) fn terminals_list(
    terminals: State<'_, Terminals>,
) -> Result<Vec<ListedTerminal>, String> {
    let listed = terminals.list().map_err(told)?.into_iter();
    let rows = listed.map(|terminal| ListedTerminal {
        id: terminal.id,
        kind: match terminal.kind {
            Kind::Shell => "shell",
            Kind::Agent => "claude",
        },
        state: match terminal.state {
            Life::Running => "running",
            Life::Ended => "ended",
        },
    });
    Ok(rows.collect())
}

/// Every terminal ends with the app.
pub(crate) fn end_all(terminals: &Terminals) {
    warn_of_what_still_runs(terminals.end_all());
}

pub(super) fn warn_of_what_still_runs(still_run: Option<usize>) {
    match still_run {
        Some(0) => {}
        Some(count) => {
            log::warn!("terminal: {count} program(s) still run after the end of their terminal");
        }
        None => log::warn!("terminal: the programs of an ended terminal could not be listed"),
    }
}

fn told(refusal: Refusal) -> String {
    match refusal {
        Refusal::NotSupportedHere => coded("terminal-not-supported", ""),
        Refusal::TooMany => coded("terminal-too-many", ""),
        Refusal::NoFolder => coded("terminal-folder-missing", ""),
        Refusal::MessageNotCarried => coded("terminal-message-not-carried", ""),
        Refusal::Unknown => coded("terminal-unknown", ""),
        Refusal::Ended => coded("terminal-ended", ""),
        Refusal::InputFull => coded("terminal-input-full", ""),
        Refusal::UnknownProgramFile(file) => coded("terminal-unknown-program-file", file.display()),
        Refusal::NotStarted(error) => coded("terminal-not-started", error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refusal_is_told_by_its_code_and_the_system_s_reason() {
        assert_eq!(told(Refusal::Ended), "terminal-ended");
        let error = std::io::Error::other("no pty left");
        assert_eq!(
            told(Refusal::NotStarted(error)),
            "terminal-not-started: no pty left"
        );
    }
}

#[cfg(test)]
mod generated_types_tests;
