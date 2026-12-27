use confined_files::{FormatStanding, format_standing};
use hand_rules::names::{AppCopy, AppPicked, BundleId};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::state::HandTrouble;

const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "v";

/// The apps the person picked, the oldest first; at most one copy of each.
#[derive(Clone, Debug, Default)]
pub(crate) struct Picks(Vec<AppPicked>);

/// The text of the one item they are kept in.
#[derive(Serialize, Deserialize)]
struct Kept {
    v: u32,
    picks: Vec<AppPicked>,
}

/// Why nothing counts as picked, and nothing is written either.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NotRead {
    Newer,
    /// The Keychain did not hand it over, or it is not what Atlas wrote.
    Unreadable,
}

impl From<NotRead> for HandTrouble {
    fn from(why: NotRead) -> Self {
        match why {
            NotRead::Newer => Self::PicksOfANewerAtlas,
            NotRead::Unreadable => Self::PicksNotReadable,
        }
    }
}

impl Picks {
    /// Of the item's text; without an item nothing is picked yet.
    pub(crate) fn read(text: Option<&str>) -> Result<Self, NotRead> {
        let Some(text) = text else {
            return Ok(Self::default());
        };
        let whole: Value = serde_json::from_str(text).map_err(|_| NotRead::Unreadable)?;
        if format_standing(&whole, FORMAT_FIELD, FORMAT) == FormatStanding::Newer {
            return Err(NotRead::Newer);
        }
        let kept: Kept = serde_json::from_value(whole).map_err(|_| NotRead::Unreadable)?;
        Ok(Self(kept.picks))
    }

    pub(crate) fn text(&self) -> Option<String> {
        let kept = Kept {
            v: FORMAT,
            picks: self.0.clone(),
        };
        serde_json::to_string(&kept).ok()
    }

    pub(crate) fn all(&self) -> &[AppPicked] {
        &self.0
    }

    pub(crate) fn find(&self, id: &str) -> Option<&AppPicked> {
        self.0.iter().find(|picked| picked.app.id.as_str() == id)
    }

    /// Whether it is this very copy: another at another place was not picked.
    pub(crate) fn has(&self, app: &AppCopy) -> bool {
        self.0.iter().any(|picked| picked.app == *app)
    }

    /// Whether it is this very copy and still signed as it was picked. Another program may stand at its
    /// path by now, and one kept without a signature fits none.
    pub(crate) fn fits(&self, app: &AppCopy, requirement: &str) -> bool {
        let mut picked = self.0.iter().filter(|picked| picked.app == *app);
        !requirement.is_empty() && picked.any(|picked| picked.requirement == requirement)
    }

    /// In the place of an earlier copy, which may be gone.
    pub(crate) fn add(&mut self, new: AppPicked) {
        match self.0.iter_mut().find(|one| one.app.id == new.app.id) {
            Some(one) => *one = new,
            None => self.0.push(new),
        }
    }

    pub(crate) fn keep(&mut self, is_there: impl Fn(&AppPicked) -> bool) {
        self.0.retain(is_there);
    }

    pub(crate) fn remove(&mut self, id: &BundleId) {
        self.0.retain(|picked| picked.app.id != *id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::planted::installed;

    fn picked(id: &str, name: &str) -> AppPicked {
        AppPicked {
            app: installed(id, name).copy,
            name: name.into(),
            requirement: String::new(),
            at_ms: 0,
        }
    }

    #[test]
    fn what_was_picked_reads_back_as_it_was_kept() {
        let mut picks = Picks::default();
        picks.add(picked("com.apple.reminders", "미리 알림"));
        picks.add(picked("com.apple.Notes", "메모"));
        let read = Picks::read(picks.text().as_deref()).expect("reads");
        assert_eq!(read.all(), picks.all());
        assert!(read.find("com.apple.notes").is_some());
        assert!(read.find("메모").is_none());
        assert!(Picks::read(None).expect("no item").all().is_empty());
    }

    #[test]
    fn a_copy_at_another_place_is_not_picked_until_it_takes_the_place_of_the_first() {
        let mut picks = Picks::default();
        picks.add(picked("com.apple.notes", "메모"));
        let mut moved = picked("com.apple.notes", "메모");
        moved.app.path = "/Users/a/메모.app".into();
        assert!(!picks.has(&moved.app));
        picks.add(moved.clone());
        assert_eq!(picks.all(), [moved]);
    }

    #[test]
    fn a_pick_fits_only_the_signature_it_was_picked_with() {
        let mut picks = Picks::default();
        let mut notes = picked("com.apple.notes", "메모");
        picks.add(notes.clone());
        assert!(!picks.fits(&notes.app, ""), "it was kept without one");
        notes.requirement = "anchor apple".into();
        picks.add(notes.clone());
        assert!(picks.fits(&notes.app, "anchor apple"));
        assert!(!picks.fits(&notes.app, "cdhash H\"00\""));
    }

    #[test]
    fn an_item_of_a_newer_atlas_or_of_nobody_is_no_list_of_picks() {
        let newer = r#"{"v":2,"picks":{}}"#;
        assert_eq!(Picks::read(Some(newer)).err(), Some(NotRead::Newer));
        for text in ["", "[]", r#"{"v":1}"#, r#"{"picks":[]}"#] {
            assert_eq!(Picks::read(Some(text)).err(), Some(NotRead::Unreadable));
        }
    }
}
