use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use atlas_contract::DoorCode;

use super::changes::{Ended, OnStep};
use super::{Door, OfferId};
use crate::Claim;

#[cfg(test)]
mod tests;

/// How long an offer waits for its press, and an answer for whoever asks for it again.
const KEPT_FOR: Duration = Duration::from_mins(10);

pub(super) type Run = Box<dyn Fn(&Door, &OnStep) -> Arc<[Ended]> + Send>;
/// Empty while the press runs.
pub(super) type Answer = Arc<OnceLock<Result<Arc<[Ended]>, DoorCode>>>;

pub(super) struct Offer {
    pub act: &'static str,
    pub claims: Vec<Claim>,
    pub made_at: Instant,
    pub run: Run,
}

struct Press {
    act: &'static str,
    claims: Vec<Claim>,
    /// Of a running press when it began.
    ended_at: Instant,
    answer: Answer,
}

#[derive(Default, PartialEq, Eq)]
enum Entrance {
    #[default]
    Open,
    Closed,
}

/// What a press finds under its id.
pub(super) enum Found {
    Begins(Run, Answer),
    /// Another caller pressed it first.
    Begun(Answer),
}

/// The offers and the presses of the last ten minutes, and whether any may still begin.
#[derive(Default)]
pub(super) struct Desk {
    entrance: Entrance,
    offers: HashMap<OfferId, Offer>,
    presses: HashMap<OfferId, Press>,
}

impl Desk {
    pub(super) fn put(&mut self, id: OfferId, offer: Offer) {
        self.offers.insert(id, offer);
    }

    /// Takes every claim of the offer or none. O(presses of the last ten minutes).
    pub(super) fn begin(
        &mut self,
        act: &'static str,
        id: OfferId,
        now: Instant,
    ) -> Result<Found, DoorCode> {
        let pressed = self.presses.get(&id);
        if let Some(press) = pressed.filter(|press| press.act == act && press.is_kept(now)) {
            return Ok(Found::Begun(Arc::clone(&press.answer)));
        }
        if let Some(closing) = self.closing() {
            return Err(closing);
        }
        let Entry::Occupied(offer) = self.offers.entry(id) else {
            return Err(DoorCode::OfferExpired);
        };
        if offer.get().act != act || !is_kept(offer.get().made_at, now) {
            return Err(DoorCode::OfferExpired);
        }
        let mut running = self.presses.values().filter(|press| press.is_running());
        if running.any(|press| press.holds_any_of(&offer.get().claims)) {
            return Err(DoorCode::Busy);
        }
        let Offer { claims, run, .. } = offer.remove();
        let answer = Answer::default();
        self.presses.insert(
            id,
            Press {
                act,
                claims,
                ended_at: now,
                answer: Arc::clone(&answer),
            },
        );
        Ok(Found::Begins(run, answer))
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

    pub(super) fn is_any_press_running(&self) -> bool {
        self.presses.values().any(Press::is_running)
    }

    pub(super) fn close(&mut self) {
        self.entrance = Entrance::Closed;
    }

    pub(super) fn closing(&self) -> Option<DoorCode> {
        (self.entrance == Entrance::Closed).then_some(DoorCode::AppClosing)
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

impl Press {
    fn is_kept(&self, now: Instant) -> bool {
        self.is_running() || is_kept(self.ended_at, now)
    }

    fn is_running(&self) -> bool {
        self.answer.get().is_none()
    }

    fn holds_any_of(&self, claims: &[Claim]) -> bool {
        let meets_one = |held: &Claim| claims.iter().any(|claim| held.meets(claim));
        self.claims.iter().any(meets_one)
    }
}
