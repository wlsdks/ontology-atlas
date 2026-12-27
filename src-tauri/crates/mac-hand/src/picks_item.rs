//! The picks as Atlas holds them over the one item they are kept in.

use crate::kept_item::KeptItem;
use crate::picks::{NotRead, Picks};

/// Why a change of the picks was not made.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NotChanged {
    NotRead(NotRead),
    NotWritten,
}

/// What the item said, read once. In the login keychain any program of the account can write it without a
/// question, so what it says later is not taken over, and the next change puts Atlas's own list back.
#[derive(Default)]
pub(crate) struct KeptPicks(Option<Picks>);

impl KeptPicks {
    /// One that did not read is read again by the next who asks: the person may have unlocked it.
    pub(crate) fn picks(&mut self, item: &dyn KeptItem) -> Result<&Picks, NotRead> {
        if self.0.is_none() {
            self.0 = Some(read(item)?);
        }
        Ok(self.0.get_or_insert_default())
    }

    /// Writes the change first: what the item did not take is not changed. One that does not read is left
    /// as it is.
    pub(crate) fn change(
        &mut self,
        item: &dyn KeptItem,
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

pub(crate) fn read(item: &dyn KeptItem) -> Result<Picks, NotRead> {
    Picks::read(item.text()?.as_deref())
}
