//! Whether the person has the session list read, as the page last said it. The page keeps the choice; it
//! stands here too so that Atlas knows it with no page open.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use confined_files::{StoredError, StoredRecord, read_stored, replace_stored};
use serde::{Deserialize, Serialize};

const FORMAT: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Choice {
    format: u32,
    is_read: bool,
}

/// The file it is kept in.
#[derive(Debug)]
pub(crate) struct ListChoice {
    file: PathBuf,
    turn: Mutex<()>,
}

impl ListChoice {
    pub(crate) fn inside(app_data: &Path) -> Self {
        Self {
            file: app_data.join("session-list.json"),
            turn: Mutex::new(()),
        }
    }

    fn read(&self) -> Result<StoredRecord<Choice>, StoredError> {
        let read = read_stored(&self.file, "format", FORMAT, |bytes| {
            serde_json::from_slice(bytes)
        });
        read.map_err(StoredError::from)
    }

    /// `None` where no page ever said it, and where the file says nothing this build can read: then
    /// nothing is read before a page says it anew.
    pub(super) fn kept(&self) -> Option<bool> {
        let choice = self.read().ok()?.own()?;
        Some(choice.is_read)
    }

    /// Keeps how the read stands. Of two words told at once, whoever comes last writes the one that holds.
    pub(crate) fn follow(&self) {
        let Ok(_turn) = self.turn.lock() else {
            return;
        };
        if let Err(error) = self.keep(super::list_is_on()) {
            log::warn!("session list: the choice to read it could not be kept: {error}");
        }
    }

    /// A "no" that cannot be written takes an earlier "yes" away, so that none outlives it.
    fn keep(&self, is_read: bool) -> Result<(), StoredError> {
        if self.kept() == Some(is_read) {
            return Ok(());
        }
        let written = self.write(is_read);
        if written.is_err() && !is_read && self.kept() == Some(true) {
            std::fs::remove_file(&self.file)?;
        }
        written
    }

    fn write(&self, is_read: bool) -> Result<(), StoredError> {
        let format = FORMAT;
        let mut choice = self.read()?.with(Choice { format, is_read })?;
        let text = serde_json::to_vec(&*choice).map_err(std::io::Error::from)?;
        replace_stored(&self.file, &mut choice, &text).map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use confined_files::fault_points::{Fault, FaultRun};

    use super::*;
    use crate::test_folder::TestFolder;

    #[test]
    fn what_the_page_said_last_is_known_to_the_next_start() {
        let app_data = TestFolder::canonical("list-choice");
        let choice = ListChoice::inside(&app_data);
        assert_eq!(choice.kept(), None, "no page said anything yet");
        for said in [true, false, false, true] {
            choice.keep(said).unwrap();
            assert_eq!(ListChoice::inside(&app_data).kept(), Some(said));
        }
    }

    /// At every point at which the disk can refuse.
    #[test]
    fn a_no_that_cannot_be_written_leaves_no_yes_behind() {
        for number in 0.. {
            let app_data = TestFolder::canonical("list-choice-fault");
            let choice = ListChoice::inside(&app_data);
            choice.keep(true).unwrap();
            let run = FaultRun::under(&app_data, number, Fault::Fails);
            let written = choice.keep(false);
            let was_reached = run.reached().is_some();
            drop(run);
            assert_ne!(choice.kept(), Some(true), "point {number}: {written:?}");
            if !was_reached {
                assert!(number > 0, "no write passed a point");
                break;
            }
        }
    }

    #[test]
    fn a_newer_session_list_choice_is_kept_as_it_is() {
        let app_data = TestFolder::canonical("list-choice-newer");
        let choice = ListChoice::inside(&app_data);
        let newer = r#"{"format":2,"isRead":true}"#;
        std::fs::write(&choice.file, newer).unwrap();
        assert_eq!(choice.kept(), None);
        assert!(choice.keep(false).is_err());
        assert_eq!(std::fs::read_to_string(&choice.file).unwrap(), newer);
    }

    #[test]
    fn a_damaged_file_says_nothing_and_the_next_word_replaces_it() {
        let app_data = TestFolder::canonical("list-choice-damaged");
        let choice = ListChoice::inside(&app_data);
        std::fs::write(&choice.file, "{").unwrap();
        assert_eq!(choice.kept(), None);
        choice.keep(false).unwrap();
        assert_eq!(choice.kept(), Some(false));
    }
}
