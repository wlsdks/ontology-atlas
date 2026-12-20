//! `running` where Atlas has no sandbox to run a fix's commands in: none starts, so no terminal
//! ever exists, and the type says so.

use std::convert::Infallible;
use std::path::PathBuf;
use std::process::Command;

use super::{Owner, TerminalExit, TerminalOutput};
use fix_sandbox::CommandEnd;

/// The answer to every start.
const ONLY_ON_MACOS: &str = "fix commands run only on macOS";

pub(super) struct Terminal {
    pub(super) owner: Owner,
    never: Infallible,
}

impl Terminal {
    pub(super) fn spawn(
        _owner: Owner,
        _command: Command,
        _limit: usize,
        temp: Option<PathBuf>,
        _end: Option<CommandEnd>,
    ) -> Result<Self, String> {
        if let Some(temp) = temp {
            let _ = fix_sandbox::remove_tree(&temp);
        }
        Err(ONLY_ON_MACOS.to_string())
    }

    pub(super) fn output(&self) -> TerminalOutput {
        match self.never {}
    }

    pub(super) async fn wait(&self) -> Result<TerminalExit, String> {
        match self.never {}
    }

    pub(super) fn kill(&self) {
        match self.never {}
    }

    pub(super) fn temp_parent(&self) -> Option<PathBuf> {
        match self.never {}
    }

    pub(super) fn release(&self) {
        match self.never {}
    }
}
