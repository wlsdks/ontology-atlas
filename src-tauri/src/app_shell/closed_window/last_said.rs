//! What the page last said that Atlas has to know before any page ran, as after a start at login: the
//! choices of the person, which the page keeps too, and when the next schedule of its folder is due.

use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
#[cfg(target_os = "macos")]
use std::time::Duration;

use confined_files::{StoredError, StoredRecord, read_stored, replace_stored};
use serde::{Deserialize, Serialize};

use crate::app_shell::agents_after_quit::AgentsAfterQuit;
use crate::app_shell::language::Language;

const FORMAT: u32 = 1;

#[expect(clippy::struct_excessive_bools, reason = "each is a choice of its own")]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct LastSaid {
    pub(super) ends_with_window: bool,
    pub(super) tells_of_waits: bool,
    #[serde(default)]
    pub(super) agents_after_quit: AgentsAfterQuit,
    #[serde(default)]
    pub(super) tells_of_work_over_minutes: Option<NonZeroU32>,
    #[serde(default)]
    pub(super) tells_of_task_ends: bool,
    #[serde(default)]
    pub(super) notices_sound: bool,
    #[serde(default)]
    pub(super) keeps_awake: bool,
    #[serde(default)]
    pub(super) comes_out: ComesOut,
    /// Of the window, for the menu bar before it opens.
    #[serde(default)]
    pub(super) language: Option<Language>,
    /// In milliseconds since 1970.
    #[serde(default)]
    pub(super) next_at: Option<u64>,
}

/// For what Moru comes out on the screen.
#[expect(clippy::struct_excessive_bools, reason = "each is a switch of its own")]
#[cfg_attr(test, derive(ts_rs::TS))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ComesOut {
    pub(crate) for_waits: bool,
    pub(crate) for_failures: bool,
    /// For the end of work that took this long; none for no such end.
    pub(crate) after_work_minutes: Option<NonZeroU32>,
    /// For what is no session: this Mac, a merge, a plan, a schedule.
    #[serde(default)]
    pub(crate) for_news: bool,
    /// With others and for nothing: a show once all work is over.
    #[serde(default)]
    pub(crate) for_shows: bool,
}

impl ComesOut {
    #[cfg(target_os = "macos")]
    pub(crate) fn after_work(self) -> Option<Duration> {
        Some(Duration::from_mins(self.after_work_minutes?.get().into()))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct Kept {
    format: u32,
    #[serde(flatten)]
    said: LastSaid,
}

fn file_in(app_data: &Path) -> PathBuf {
    app_data.join("closed-window.json")
}

fn stored(file: &Path) -> Result<StoredRecord<Kept>, StoredError> {
    let read = read_stored(file, "format", FORMAT, |bytes| {
        serde_json::from_slice(bytes)
    });
    read.map_err(StoredError::from)
}

/// `None` where no page ever said them, and where the file says nothing this build can read.
pub(super) fn kept(app_data: &Path) -> Option<LastSaid> {
    Some(stored(&file_in(app_data)).ok()?.own()?.said)
}

pub(super) fn keep(app_data: &Path, said: LastSaid) -> Result<(), StoredError> {
    if kept(app_data) == Some(said) {
        return Ok(());
    }
    let file = file_in(app_data);
    let format = FORMAT;
    let mut record = stored(&file)?.with(Kept { format, said })?;
    let text = serde_json::to_vec(&*record).map_err(std::io::Error::from)?;
    replace_stored(&file, &mut record, &text).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_page_said_last_is_known_to_the_next_start() {
        let app_data = tempfile::tempdir().unwrap();
        assert_eq!(kept(app_data.path()), None, "no page said anything yet");
        for tells_of_waits in [true, false, true] {
            let said = LastSaid {
                ends_with_window: !tells_of_waits,
                tells_of_waits,
                agents_after_quit: if tells_of_waits {
                    AgentsAfterQuit::GoOn
                } else {
                    AgentsAfterQuit::Stop
                },
                tells_of_work_over_minutes: NonZeroU32::new(u32::from(tells_of_waits) * 5),
                tells_of_task_ends: !tells_of_waits,
                notices_sound: tells_of_waits,
                keeps_awake: tells_of_waits,
                comes_out: ComesOut {
                    for_waits: tells_of_waits,
                    ..ComesOut::default()
                },
                language: tells_of_waits.then_some(Language::Japanese),
                next_at: tells_of_waits.then_some(1_798_200_000_000),
            };
            keep(app_data.path(), said).unwrap();
            assert_eq!(kept(app_data.path()), Some(said));
        }
    }

    #[test]
    fn a_file_of_before_work_was_told_of_still_holds() {
        let app_data = tempfile::tempdir().unwrap();
        let before = r#"{"format":1,"endsWithWindow":false,"tellsOfWaits":true}"#;
        std::fs::write(file_in(app_data.path()), before).unwrap();
        let said = kept(app_data.path()).unwrap();
        assert!(said.tells_of_waits);
        assert_eq!(said.tells_of_work_over_minutes, None);
        assert_eq!(said.comes_out, ComesOut::default(), "nobody asked for him");
        assert!(!said.keeps_awake && !said.notices_sound && !said.tells_of_task_ends);
        assert_eq!(said.agents_after_quit, AgentsAfterQuit::Ask);
        assert_eq!(said.language, None, "the menu bar asks macOS");
    }

    #[test]
    fn a_newer_closed_window_file_is_kept_as_it_is() {
        let app_data = tempfile::tempdir().unwrap();
        let newer = r#"{"format":2,"tellsOfWaits":"at night"}"#;
        std::fs::write(file_in(app_data.path()), newer).unwrap();
        assert_eq!(kept(app_data.path()), None);
        assert!(keep(app_data.path(), LastSaid::default()).is_err());
        let after = std::fs::read_to_string(file_in(app_data.path())).unwrap();
        assert_eq!(after, newer);
    }
}
