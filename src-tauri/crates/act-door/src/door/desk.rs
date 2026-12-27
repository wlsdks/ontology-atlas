use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use atlas_contract::DoorCode;

use super::changes::{Ended, OnStep};
use super::{Door, OfferId};
use crate::{Claim, StopsFirst, Turn};

#[cfg(test)]
mod tests;

/// How long an offer waits for its press, and an answer for whoever asks for it again.
const KEPT_FOR: Duration = Duration::from_mins(10);

pub(super) type Run = Box<dyn Fn(&Door, &Turn, &OnStep) -> Arc<[Ended]> + Send>;
/// Empty while the press waits for its turn or runs.
pub(super) type Answer = Arc<OnceLock<Result<Arc<[Ended]>, DoorCode>>>;

pub(super) struct Offer {
    pub act: &'static str,
    pub claims: Arc<[Claim]>,
    pub made_at: Instant,
    pub stops_first: Option<StopsFirst>,
    pub run: Run,
}

struct Press {
    act: &'static str,
    /// Of a press without its answer when it was made.
    ended_at: Instant,
    answer: Answer,
}

/// What a press finds under its id.
pub(super) enum Found {
    Begins {
        offer: Offer,
        answer: Answer,
    },
    /// Another caller pressed it first.
    Begun(Answer),
}

/// The offers and the presses of the last ten minutes.
#[derive(Default)]
pub(super) struct Desk {
    offers: HashMap<OfferId, Offer>,
    presses: HashMap<OfferId, Press>,
}

impl Desk {
    pub(super) fn put(&mut self, id: OfferId, offer: Offer) {
        self.offers.insert(id, offer);
    }

    /// What the offer stops before anything can wait, for its first press alone.
    pub(super) fn take_stop(
        &mut self,
        act: &'static str,
        id: OfferId,
        now: Instant,
    ) -> Option<StopsFirst> {
        let offer = self.offers.get_mut(&id)?;
        offer.is_for(act, now).then(|| offer.stops_first.take())?
    }

    /// An offer is taken from the desk by its first press, before that waits for its turn. Whoever
    /// presses it meanwhile has the answer of the first.
    pub(super) fn take(
        &mut self,
        act: &'static str,
        id: OfferId,
        now: Instant,
    ) -> Result<Found, DoorCode> {
        let pressed = self.presses.get(&id);
        if let Some(press) = pressed.filter(|press| press.act == act && press.is_kept(now)) {
            return Ok(Found::Begun(Arc::clone(&press.answer)));
        }
        let Entry::Occupied(offer) = self.offers.entry(id) else {
            return Err(DoorCode::OfferExpired);
        };
        if !offer.get().is_for(act, now) {
            return Err(DoorCode::OfferExpired);
        }
        let offer = offer.remove();
        let answer = Answer::default();
        self.presses.insert(
            id,
            Press {
                act,
                ended_at: now,
                answer: Arc::clone(&answer),
            },
        );
        Ok(Found::Begins { offer, answer })
    }

    /// Its press got no turn: every caller of it hears why, and a later one may press again.
    pub(super) fn put_back(&mut self, id: OfferId, offer: Offer, refused: DoorCode) {
        if let Some(press) = self.presses.remove(&id) {
            press.answer.get_or_init(|| Err(refused));
        }
        self.put(id, offer);
    }

    pub(super) fn end(
        &mut self,
        id: OfferId,
        answer: Result<Arc<[Ended]>, DoorCode>,
        now: Instant,
    ) {
        if let Some(press) = self.presses.get_mut(&id) {
            press.ended_at = now;
            press.answer.get_or_init(|| answer);
        }
    }

    /// Hands back the offers that ran out: they hold values of an act, whose drop is code of the act.
    pub(super) fn forget_the_old(&mut self, now: Instant) -> Vec<Offer> {
        self.presses.retain(|_, press| press.is_kept(now));
        let old = self
            .offers
            .extract_if(|_, offer| !is_kept(offer.made_at, now));
        old.map(|(_, offer)| offer).collect()
    }
}

fn is_kept(since: Instant, now: Instant) -> bool {
    now.saturating_duration_since(since) < KEPT_FOR
}

impl Offer {
    fn is_for(&self, act: &'static str, now: Instant) -> bool {
        self.act == act && is_kept(self.made_at, now)
    }
}

impl Press {
    fn is_kept(&self, now: Instant) -> bool {
        self.is_running() || is_kept(self.ended_at, now)
    }

    fn is_running(&self) -> bool {
        self.answer.get().is_none()
    }
}
