//! The one item of the login Keychain the picks are kept in. No file: any program of the person's account
//! can write a file, and an agent could so pick an app for itself.

use crate::picks::{NotRead, Picks};

#[cfg(any(target_os = "macos", test))]
pub(crate) mod keychain;

/// Whether this build keeps the picks in memory. The app refuses to build for release with it.
pub const PICKS_STAND_IN: bool = cfg!(any(test, feature = "test-hooks"));

/// Where the text of the picks is kept.
pub(crate) trait PicksItem: Send + Sync {
    /// `None` without an item.
    fn text(&self) -> Result<Option<String>, NotRead>;
    fn write(&self, text: &str) -> Result<(), NotWritten>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct NotWritten;

/// Why a change of the picks was not made.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NotChanged {
    NotRead(NotRead),
    NotWritten,
}

/// What the item said, read once. Any program of the account can write it without a question, so what it
/// says later is not taken over, and the next change puts Atlas's own list back.
#[derive(Default)]
pub(crate) struct KeptPicks(Option<Picks>);

impl KeptPicks {
    /// One that did not read is read again by the next who asks: the person may have unlocked it.
    pub(crate) fn picks(&mut self, item: &dyn PicksItem) -> Result<&Picks, NotRead> {
        if self.0.is_none() {
            self.0 = Some(read(item)?);
        }
        Ok(self.0.get_or_insert_default())
    }

    /// Writes the change first: what the item did not take is not changed. One that does not read is left
    /// as it is.
    pub(crate) fn change(
        &mut self,
        item: &dyn PicksItem,
        change: impl FnOnce(&mut Picks),
    ) -> Result<Picks, NotChanged> {
        let mut picks = self.picks(item).map_err(NotChanged::NotRead)?.clone();
        change(&mut picks);
        let text = picks.text().ok_or(NotChanged::NotWritten)?;
        item.write(&text).map_err(|_| NotChanged::NotWritten)?;
        self.0 = Some(picks.clone());
        Ok(picks)
    }
}

fn read(item: &dyn PicksItem) -> Result<Picks, NotRead> {
    Picks::read(item.text()?.as_deref())
}

/// Without a Keychain, as where the hand is not offered.
pub(crate) struct NoItem;

impl PicksItem for NoItem {
    fn text(&self) -> Result<Option<String>, NotRead> {
        Ok(None)
    }

    fn write(&self, _: &str) -> Result<(), NotWritten> {
        Err(NotWritten)
    }
}
