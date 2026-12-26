//! Which press of an answer counts. A button may come to stand under a pointer or a finger that was
//! already on its way, so a press begins and ends half a second after its button came to its place.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use objc2_foundation::NSRect;

use super::layout::Name;

const STANDS_FOR: Duration = Duration::from_millis(500);
const STILL_THERE: f64 = 1.0;

#[derive(Debug, Clone, Copy)]
struct Stood {
    /// Where it began to stand: a slow drift is measured from there, not from its last step.
    place: NSRect,
    since: Instant,
}

#[derive(Debug, Default)]
pub(super) struct Guard {
    buttons: BTreeMap<Name, Stood>,
    /// The press under way: its button, and since when that stood as it began.
    began: Option<(Name, Instant)>,
}

impl Guard {
    /// `buttons`: all that take an answer now, and where each is seen.
    pub(super) fn stand(&mut self, buttons: BTreeMap<Name, NSRect>, now: Instant) {
        let stood = std::mem::take(&mut self.buttons);
        let stays = |name: &Name, place: NSRect| {
            let before = stood.get(name)?;
            is_there(before.place, place).then_some(*before)
        };
        self.buttons = buttons
            .into_iter()
            .map(|(name, place)| {
                let stood = stays(&name, place).unwrap_or(Stood { place, since: now });
                (name, stood)
            })
            .collect();
    }

    /// A key came to it, so what its reader has read of it begins here.
    pub(super) fn is_reached(&mut self, name: &Name, now: Instant) {
        if let Some(stood) = self.buttons.get_mut(name) {
            stood.since = now;
        }
    }

    pub(super) fn is_awake(&self, name: &Name, now: Instant) -> bool {
        self.buttons
            .get(name)
            .is_some_and(|stood| now.saturating_duration_since(stood.since) >= STANDS_FOR)
    }

    pub(super) fn all_awake(&self, now: Instant) -> bool {
        self.buttons.keys().all(|name| self.is_awake(name, now))
    }

    pub(super) fn begins(&mut self, name: &Name, now: Instant) {
        self.began = self
            .buttons
            .get(name)
            .filter(|_| self.is_awake(name, now))
            .map(|stood| (name.clone(), stood.since));
    }

    /// Whether the press that ends here on `name` counts.
    pub(super) fn ends(&mut self, name: &Name) -> bool {
        let since = self.buttons.get(name).map(|stood| stood.since);
        self.began
            .take()
            .is_some_and(|(on, stood)| on == *name && Some(stood) == since)
    }
}

fn is_there(one: NSRect, other: NSRect) -> bool {
    [
        one.origin.x - other.origin.x,
        one.origin.y - other.origin.y,
        one.size.width - other.size.width,
        one.size.height - other.size.height,
    ]
    .iter()
    .all(|moved| moved.abs() < STILL_THERE)
}

#[cfg(test)]
mod tests {
    use super::super::layout::{Piece, rect};
    use super::*;

    fn allow() -> Name {
        Name::Of("card".into(), Piece::Allow(0))
    }

    fn deny() -> Name {
        Name::Of("card".into(), Piece::Deny(0))
    }

    fn at(top: f64) -> BTreeMap<Name, NSRect> {
        [
            (allow(), rect(10.0, top, 90.0, 28.0)),
            (deny(), rect(110.0, top, 60.0, 28.0)),
        ]
        .into()
    }

    fn counts(guard: &mut Guard, began: Instant) -> bool {
        guard.begins(&allow(), began);
        guard.ends(&allow())
    }

    #[test]
    fn a_press_counts_once_its_button_stood_for_half_a_second() {
        let start = Instant::now();
        let mut guard = Guard::default();
        guard.stand(at(0.0), start);
        assert!(!counts(&mut guard, start + Duration::from_millis(499)));
        assert!(counts(&mut guard, start + STANDS_FOR));
        // Drawn again in its place, it stands as before.
        guard.stand(at(0.4), start + STANDS_FOR);
        assert!(counts(&mut guard, start + STANDS_FOR));
    }

    #[test]
    fn a_button_that_drifts_slowly_does_not_stand() {
        let start = Instant::now();
        let mut guard = Guard::default();
        let mut now = start;
        for step in 0..60 {
            now = start + Duration::from_millis(16) * step;
            guard.stand(at(f64::from(step) * 0.5), now);
            assert!(!counts(&mut guard, now), "step {step}");
        }
        assert!(counts(&mut guard, now + STANDS_FOR));
    }

    #[test]
    fn a_press_that_began_early_or_elsewhere_does_not_count_however_late_it_ends() {
        let start = Instant::now();
        let mut guard = Guard::default();
        guard.stand(at(0.0), start);
        guard.begins(&allow(), start);
        assert!(!guard.ends(&allow()), "it began too early");
        assert!(!guard.ends(&allow()), "nothing began");
        guard.begins(&deny(), start + STANDS_FOR);
        assert!(!guard.ends(&allow()), "it began on another");
    }

    #[test]
    fn whatever_moves_a_button_or_brings_it_back_starts_its_half_second_anew() {
        type Change = fn(&mut Guard, Instant);
        let start = Instant::now();
        let later = start + STANDS_FOR;
        let changes: [Change; 3] = [
            |guard, now| guard.stand(at(40.0), now),
            |guard, now| {
                guard.stand(BTreeMap::new(), now);
                guard.stand(at(0.0), now);
            },
            |guard, now| guard.is_reached(&allow(), now),
        ];
        for change in changes {
            let mut guard = Guard::default();
            guard.stand(at(0.0), start);
            guard.begins(&allow(), later);
            change(&mut guard, later);
            assert!(!guard.ends(&allow()), "it came under a press");
            assert!(!counts(&mut guard, later));
            assert!(counts(&mut guard, later + STANDS_FOR));
        }
    }
}
