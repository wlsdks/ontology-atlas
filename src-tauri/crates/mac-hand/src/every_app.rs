//! The person's one yes for every app that is neither shut nor needs a yes of its own. It is kept with the
//! picks. Off holds from the press on, in this run at least, whatever the keychain and the act log do then.

use crate::Desk;
use crate::board::Board;
use crate::conversation::Conversation;
use crate::operations::HandStateItem;
use crate::picks::Picks;
use crate::picks_item::NotChanged;
use crate::state::HandEveryApp;

#[derive(Debug)]
pub(crate) struct EveryApp {
    told: HandEveryApp,
    /// How often it was turned off, so that a press can tell whether an Off came after it.
    ended: u64,
    /// Turned off since it was allowed last: what the item still says of it does not count.
    is_ended: bool,
    /// The Off whose first half is done and whose second is still to come.
    halfway: Option<u64>,
}

impl Default for EveryApp {
    fn default() -> Self {
        Self {
            told: HandEveryApp {
                is_allowed: false,
                is_kept: Some(true),
            },
            ended: 0,
            is_ended: false,
            halfway: None,
        }
    }
}

/// Why every app is still not allowed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StillAsked {
    NotKept,
    /// The person turned it off while it was being allowed.
    EndedAgain,
}

impl EveryApp {
    pub(crate) const fn told(&self) -> HandEveryApp {
        self.told
    }

    pub(crate) const fn ended(&self) -> u64 {
        self.ended
    }

    /// Takes the word out of `picks` where an Off came after it.
    pub(crate) const fn holds_back(&self, picks: &mut Picks) {
        if self.is_ended {
            picks.allow_every_app(false);
        }
    }
}

impl Board {
    /// Only the picks stay: what a conversation was let into beside them is asked for anew.
    fn ends_every_app(&mut self) -> u64 {
        self.every_app.is_ended = true;
        self.every_app.ended += 1;
        self.picks.allow_every_app(false);
        self.talks().for_each(Conversation::takes_all_grants_back);
        self.tells_every_app(HandEveryApp {
            is_allowed: false,
            is_kept: None,
        });
        self.every_app.ended
    }

    fn tells_every_app(&mut self, every_app: HandEveryApp) {
        if self.every_app.told != every_app {
            self.every_app.told = every_app;
            self.tell(HandStateItem::EveryAppSet { every_app });
        }
    }

    /// As the picks say now, which were read or have just been kept.
    pub(crate) fn tells_whether_every_app(&mut self) {
        let is_allowed = self.picks.is_every_app_allowed();
        if self.every_app.told.is_allowed != is_allowed {
            self.tells_every_app(HandEveryApp {
                is_allowed,
                is_kept: Some(true),
            });
        }
    }

    /// The item took `picks`, whose change began when it had been turned off `ended` times.
    pub(crate) fn every_app_is_kept_as(&mut self, picks: &Picks, ended: u64) {
        if self.every_app.ended != ended {
            // The Off that came since says itself whether it is kept.
            return;
        }
        if picks.is_every_app_allowed() {
            self.every_app.is_ended = false;
        } else if self.every_app.is_ended {
            self.tells_every_app(HandEveryApp {
                is_allowed: false,
                is_kept: Some(true),
            });
        }
    }
}

impl Desk {
    /// `ended` is how often it was off as the person pressed.
    pub(crate) fn allows_every_app(&self, ended: u64) -> Result<(), StillAsked> {
        let is_current = || self.board().every_app.ended == ended;
        if !is_current() {
            return Err(StillAsked::EndedAgain);
        }
        self.change_picks_unless_ended(Some(ended), |picks| picks.allow_every_app(true))
            .map_err(|_: NotChanged| StillAsked::NotKept)?;
        is_current().then_some(()).ok_or(StillAsked::EndedAgain)
    }

    /// What of Off holds before a disk or the keychain is asked for anything; [`Self::ends_every_app`] goes
    /// on from there.
    pub(crate) fn asks_for_each_app_again(&self) {
        let mut board = self.board();
        board.every_app.halfway = Some(board.ends_every_app());
        self.has_changed();
    }

    /// An item that does not take it leaves it off for this run, and the person is told.
    pub(crate) fn ends_every_app(&self) {
        let ended = {
            let mut board = self.board();
            let halfway = board.every_app.halfway.take();
            if halfway != Some(board.every_app.ended) {
                board.ends_every_app()
            } else if board.every_app.is_ended {
                board.every_app.ended
            } else {
                // The person has allowed it again since, and that press has kept its own.
                return;
            }
        };
        self.has_changed();
        let kept =
            self.change_picks_unless_ended(Some(ended), |picks| picks.allow_every_app(false));
        let mut board = self.board();
        if kept.is_err() && board.every_app.ended == ended && board.every_app.is_ended {
            board.tells_every_app(HandEveryApp {
                is_allowed: false,
                is_kept: Some(false),
            });
        }
    }
}

#[cfg(test)]
#[path = "every_app_tests.rs"]
mod tests;
