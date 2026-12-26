//! The agent of a panel, which is of no task. It is in one of the same terminals and on the terminal's own
//! account, whose plan it uses.

use std::path::Path;
use std::sync::Arc;
use std::time::SystemTime;

use agent_talk::TurnLimit;
use confined_files::epoch_milliseconds;
use machine_calls::process_key::ProcessKey;
use terminal_host::{HearsTalk, HeldFrom, Opening, Program, Refusal, RuledRun, Size};

use super::StartedWork;
use crate::terminals::At;

impl StartedWork {
    /// The new terminal's id.
    pub fn open_for_a_panel(
        &self,
        folder: &Path,
        size: Size,
        run: RuledRun,
        talk: Arc<dyn HearsTalk>,
    ) -> Result<String, Refusal> {
        let place = At {
            folder,
            account: None,
        };
        let opened_at = epoch_milliseconds(SystemTime::now());
        self.host.open(Opening {
            folder: folder.to_path_buf(),
            size,
            program: Program::Ruled(Box::new(run)),
            account: None,
            status_line: self.status_line(place, opened_at),
            talk: Some(talk),
        })
    }

    /// Holds the agent of the terminal to `limit` from here on. `None` where nothing does.
    pub fn hold(&self, terminal: &str, limit: TurnLimit) -> Option<HeldFrom> {
        self.host.hold(terminal, limit)
    }

    /// Ends all that runs in the terminal and waits for it, for a few seconds. Says whether nothing is left.
    pub fn end_agent_of_a_panel(&self, terminal: &str) -> bool {
        match self.host.end(terminal) {
            Ok(left) => left == Some(0),
            Err(why) => matches!(why, Refusal::Unknown | Refusal::Ended),
        }
    }

    /// The shell of the terminal. `None` where nothing runs there any more.
    pub fn shell_of(&self, terminal: &str) -> Option<ProcessKey> {
        self.host.shell_of(terminal)
    }

    /// The same, unless the person is at the terminal or `is_needed`. `ended` is told later whether it did.
    pub fn end_unless_in_use(
        &self,
        terminal: &str,
        is_needed: impl FnOnce() -> bool + Send + 'static,
        ended: impl FnOnce(bool) + Send + 'static,
    ) {
        self.host.end_unless_in_use(terminal, is_needed, ended);
    }

    /// Ends a run that nobody sees, also where a question or words stand in its terminal.
    pub fn end_unseen(&self, terminal: &str, ended: impl FnOnce(bool) + Send + 'static) {
        self.host.end_unseen(terminal, ended);
    }
}
