//! What was said in a conversation before anybody here heard it, from the file its program keeps of it. The
//! form of that file is the program's own, so it reads the file and this only opens it.

use std::fs::File;
use std::io::{self, Read as _, Seek as _, SeekFrom};
use std::path::Path;
use std::time::SystemTime;

use agent_talk::program::{LastModel, OwnCommand, Record, TalkProgram};
use agent_talk::{Heard, SaidAt, SessionName};
use confined_files::ProbeFolder;

use crate::work_folder::WorkFolder;

/// More of its end than a conversation holds.
const READ_AT_MOST: u64 = 32 * 1024 * 1024;
const BEGINS_WITHIN: u64 = 256 * 1024;
const ENDS_WITHIN: u64 = 256 * 1024;
/// The commands stand behind the first message and all that was read for it: 474 KiB in, in one of 2026-12-28.
const TELLS_COMMANDS_WITHIN: u64 = 1024 * 1024;
/// Which conversation it was, and where.
pub struct EarlierTalk<'a> {
    pub program: &'static dyn TalkProgram,
    /// As a hook named it.
    pub file: &'a Path,
    pub session: &'a SessionName,
    pub folder: &'a Path,
    /// The name Atlas's server had in it.
    pub atlas_server: &'a str,
}

/// By which a file that grew since is told from one that did not.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileState {
    length: u64,
    changed_at: SystemTime,
}

impl FileState {
    fn of(file: &File) -> Option<Self> {
        let found = file.metadata().ok()?;
        Some(Self {
            length: found.len(),
            changed_at: found.modified().ok()?,
        })
    }

    #[cfg(feature = "test-hooks")]
    pub fn fixture_of(file: &File) -> Self {
        Self::of(file).expect("a file of a test")
    }
}

impl EarlierTalk<'_> {
    /// Whether its file is there. Nobody opens a file with the name of another conversation, or one that a link
    /// below the program's own folder leads to.
    pub fn is_there(&self) -> bool {
        self.open().is_some()
    }

    /// `None` where nobody can read it.
    pub fn file_state(&self) -> Option<FileState> {
        FileState::of(&self.open()?)
    }

    fn open(&self) -> Option<File> {
        opened(self.program, self.file, self.session)
    }

    /// What the person said first, and when. `None` where its beginning says neither.
    pub fn began(&self) -> Option<(String, SaidAt)> {
        self.program
            .began(&self.beginning(BEGINS_WITHIN)?, self.session)
    }

    /// The person's own commands, as its beginning tells them.
    pub fn own_commands(&self) -> Vec<OwnCommand> {
        let beginning = self.beginning(TELLS_COMMANDS_WITHIN);
        beginning.map_or_default(|bytes| self.program.own_commands(&bytes))
    }

    fn beginning(&self, within: u64) -> Option<Vec<u8>> {
        let mut bytes = Vec::new();
        let beginning = self.open()?.take(within).read_to_end(&mut bytes);
        beginning.ok().map(|_| bytes)
    }

    /// The version of its program that wrote last. `None` where its end does not say.
    pub fn ran_last(&self) -> Option<String> {
        let (bytes, _) = end_of(self.open()?, ENDS_WITHIN).ok()?;
        self.program.ran_last(&bytes)
    }

    /// The model that answered last. `None` where its end does not say.
    pub fn model_last(&self) -> Option<LastModel> {
        let (bytes, _) = end_of(self.open()?, ENDS_WITHIN).ok()?;
        self.program.model_last(&bytes)
    }

    /// All of it that is known, in the words of a conversation, or that something was said which is not.
    pub fn read(&self) -> (Vec<Heard>, Option<FileState>) {
        let file = self.open();
        // Before it is read, so that what comes meanwhile is read again.
        let state = file.as_ref().and_then(FileState::of);
        let (bytes, begins_later) = file
            .and_then(|file| end_of(file, READ_AT_MOST).ok())
            .unwrap_or_default();
        let folder = WorkFolder::of(self.folder);
        let heard = self.program.said_before(&Record {
            bytes: &bytes,
            begins_later,
            session: self.session,
            atlas_server: self.atlas_server,
            places: &|file| folder.name(file),
        });
        (heard, state)
    }
}

pub(crate) fn opened(
    program: &dyn TalkProgram,
    file: &Path,
    session: &SessionName,
) -> Option<File> {
    if !file.is_absolute() {
        return None;
    }
    let own = program.folder_of_records(file, session)?;
    let below = file.strip_prefix(own).ok()?.to_str()?;
    ProbeFolder::open(own).ok()?.open_file(below).ok()
}

/// And whether something stands before it.
fn end_of(mut file: File, at_most: u64) -> io::Result<(Vec<u8>, bool)> {
    let from = file.metadata()?.len().saturating_sub(at_most);
    file.seek(SeekFrom::Start(from))?;
    let mut bytes = Vec::new();
    file.take(at_most).read_to_end(&mut bytes)?;
    Ok((bytes, from > 0))
}

#[cfg(test)]
#[path = "earlier_tests.rs"]
mod tests;
