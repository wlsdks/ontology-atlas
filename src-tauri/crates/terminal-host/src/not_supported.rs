use std::path::{Path, PathBuf};

use agent_talk::program::TalkProgram;
use agent_talk::{Heard, Order, SaidAt, SessionName};

use crate::{
    Agent, Arrived, HeldFrom, Listed, NotTyped, Opening, OwnMessage, Page, Refusal, Sent, Size,
};

/// No conversation was held here, so none has a file.
pub struct EarlierTalk<'a> {
    pub program: &'static dyn TalkProgram,
    pub file: &'a Path,
    pub session: &'a SessionName,
    pub folder: &'a Path,
    pub atlas_server: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileState(());

#[cfg(feature = "test-hooks")]
impl FileState {
    pub fn fixture_of(_: &std::fs::File) -> Self {
        Self(())
    }
}

impl EarlierTalk<'_> {
    pub fn file_state(&self) -> Option<FileState> {
        None
    }

    pub fn is_there(&self) -> bool {
        false
    }

    pub fn began(&self) -> Option<(String, SaidAt)> {
        None
    }

    pub fn ran_last(&self) -> Option<String> {
        None
    }

    pub fn read(&self) -> (Vec<Heard>, Option<FileState>) {
        (Vec::new(), None)
    }
}

/// No terminal starts here, so nothing is held.
#[must_use]
pub struct StartsOnHold(());

pub struct AgentInTerminal {
    pub terminal: String,
    pub folder: PathBuf,
    pub stands: Agent,
    pub programs: Vec<PathBuf>,
    pub has_the_person: bool,
}

/// The terminals of a system Atlas runs none on.
#[derive(Clone, Default)]
pub struct Terminals(());

impl Terminals {
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn for_account(_name: &str, _home: &Path, _shell: &Path) -> Self {
        Self::default()
    }

    pub fn open(&self, _opening: Opening) -> Result<String, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn attach(&self, _id: &str, _page: Page) -> Result<u32, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn size(&self, _id: &str) -> Result<Size, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn detach(&self, _id: &str, _attach: u32) -> Result<(), Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn write(&self, _id: &str, _text: &str) -> Result<(), Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn send(&self, _id: &str, _message: &OwnMessage) -> Result<Sent, NotTyped> {
        Err(NotTyped::Gone)
    }

    pub fn hold(&self, _id: &str, _limit: agent_talk::TurnLimit) -> Option<HeldFrom> {
        None
    }

    pub fn stop(&self, _id: &str) -> Result<(), NotTyped> {
        Err(NotTyped::Gone)
    }

    pub fn resize(&self, _id: &str, _size: Size) -> Result<(), Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn drawn(&self, _id: &str, _bytes: usize) -> Result<(), Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn end(&self, _id: &str) -> Result<Option<usize>, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn shell_of(&self, _id: &str) -> Option<machine_calls::process_key::ProcessKey> {
        None
    }

    pub fn end_unless_in_use(
        &self,
        _id: &str,
        _is_needed: impl FnOnce() -> bool + Send + 'static,
        ended: impl FnOnce(bool) + Send + 'static,
    ) {
        ended(true);
    }

    pub fn end_unseen(&self, _id: &str, ended: impl FnOnce(bool) + Send + 'static) {
        ended(true);
    }

    pub fn runs_a_program(&self, _id: &str) -> Result<Option<bool>, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn programs_in(&self, _id: &str) -> Vec<u32> {
        Vec::new()
    }

    pub fn hold_starts_of(&self, _command: &str) -> StartsOnHold {
        StartsOnHold(())
    }

    pub fn agents_called(&self, _command: &str) -> Vec<AgentInTerminal> {
        Vec::new()
    }

    pub fn list(&self) -> Result<Vec<Listed>, Refusal> {
        Err(Refusal::NotSupportedHere)
    }

    pub fn answer<Noted>(&self, _order: Order<Noted>) -> Arrived {
        Arrived::NotTaken
    }

    pub fn hear_usage(&self) -> Vec<String> {
        Vec::new()
    }

    pub fn clear_what_a_crash_left() {}

    pub fn detach_pages(&self) {}

    pub fn end_all(&self) -> Option<usize> {
        Some(0)
    }
}
