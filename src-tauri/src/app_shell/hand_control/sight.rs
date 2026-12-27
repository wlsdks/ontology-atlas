//! Whether the person can see that the hand is off, by which alone the keys may turn it on, and for how long
//! it is shown over an app in full screen that it was turned. Nothing here asks the window or the clock.

use std::time::{Duration, Instant};

/// A press meant to be sure that it is off comes sooner after the first.
const SEEN_FOR: Duration = Duration::from_millis(1500);
const SHOWN_FOR: Duration = Duration::from_secs(4);
/// macOS takes the window off the screen and puts it back as it joins an app in full screen.
const BLINKS: Duration = Duration::from_millis(300);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum ByKeys {
    TurnsOff,
    TurnsOn,
    Shows,
    /// The person has only just been shown that it is off.
    Nothing,
}

/// Of the time since it was turned.
#[derive(Debug, Default)]
pub(super) struct Sight {
    seen_since: Option<Instant>,
    lost_at: Option<Instant>,
    shown_until: Option<Instant>,
}

impl Sight {
    /// On or off.
    pub(super) fn turned(&mut self, at: Instant) {
        *self = Self {
            // Off that ends and On that is not shown would look the same.
            shown_until: Some(at + SHOWN_FOR),
            ..Self::default()
        };
    }

    /// To another place, where the person has not looked yet.
    pub(super) const fn went_elsewhere(&mut self) {
        self.seen_since = None;
    }

    pub(super) fn sees(&mut self, is_in_sight: bool, at: Instant) {
        if !is_in_sight {
            self.lost_at.get_or_insert(at);
            return;
        }
        let lost = self.lost_at.take();
        if lost.is_some_and(|lost| at.duration_since(lost) > BLINKS) {
            self.seen_since = None;
        }
        self.seen_since.get_or_insert(at);
    }

    /// Whether it is shown over an app in full screen too, and for how long yet.
    pub(super) fn is_shown_for(&self, at: Instant) -> Option<Duration> {
        let left = self.shown_until?.checked_duration_since(at)?;
        (!left.is_zero()).then_some(left)
    }

    /// What the keys do now. The control has to say first whether it is in sight.
    pub(super) fn by_keys(&mut self, is_off: bool, at: Instant) -> ByKeys {
        if !is_off {
            return ByKeys::TurnsOff;
        }
        match self.seen_since {
            Some(since) if self.lost_at.is_none() => {
                if at.duration_since(since) >= SEEN_FOR {
                    ByKeys::TurnsOn
                } else {
                    ByKeys::Nothing
                }
            }
            _ => {
                self.shown_until = Some(at + SHOWN_FOR);
                ByKeys::Shows
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn ms(millis: u64) -> Duration {
        Duration::from_millis(millis)
    }

    #[test]
    fn the_keys_turn_it_on_only_once_it_was_seen_to_be_off_for_a_while() {
        let began = Instant::now();
        let mut sight = Sight::default();
        assert_eq!(sight.by_keys(false, began), ByKeys::TurnsOff);
        sight.turned(began);
        sight.sees(true, began);
        for (after, does) in [
            (600, ByKeys::Nothing),
            (1499, ByKeys::Nothing),
            (1500, ByKeys::TurnsOn),
        ] {
            assert_eq!(sight.by_keys(true, began + ms(after)), does, "{after}");
        }
    }

    /// Over an app in full screen, or turned off by a click on the page behind another window.
    #[test]
    fn out_of_sight_the_keys_show_it_and_the_next_press_waits_until_it_was_seen() {
        let began = Instant::now();
        let mut sight = Sight::default();
        sight.turned(began);
        sight.sees(false, began);
        let press = began + ms(60_000);
        assert_eq!(sight.is_shown_for(press), None);
        assert_eq!(sight.by_keys(true, press), ByKeys::Shows);
        assert_eq!(sight.is_shown_for(press), Some(SHOWN_FOR));
        sight.sees(true, press + ms(50));
        assert_eq!(sight.by_keys(true, press + ms(700)), ByKeys::Nothing);
        assert_eq!(sight.by_keys(true, press + ms(1550)), ByKeys::TurnsOn);
        sight.sees(false, press + ms(4100));
        assert_eq!(sight.by_keys(true, press + ms(4200)), ByKeys::Shows);
    }

    #[test]
    fn it_is_shown_for_four_seconds_after_each_turn_and_not_from_the_start_on() {
        let began = Instant::now();
        let mut sight = Sight::default();
        assert_eq!(sight.is_shown_for(began), None);
        sight.turned(began);
        assert_eq!(sight.is_shown_for(began + ms(3000)), Some(ms(1000)));
        assert_eq!(sight.is_shown_for(began + ms(4000)), None);
        // On again by the keys, while Off was still shown.
        sight.turned(began + ms(3000));
        assert_eq!(sight.is_shown_for(began + ms(6000)), Some(ms(1000)));
        assert_eq!(sight.is_shown_for(began + ms(7000)), None);
    }

    #[test]
    fn another_screen_begins_anew_and_a_blink_does_not() {
        let began = Instant::now();
        let mut sight = Sight::default();
        sight.turned(began);
        sight.sees(true, began);
        sight.sees(false, began + ms(4000));
        sight.sees(true, began + ms(4100));
        assert_eq!(sight.by_keys(true, began + ms(4200)), ByKeys::TurnsOn);
        sight.went_elsewhere();
        sight.sees(true, began + ms(5000));
        assert_eq!(sight.by_keys(true, began + ms(5600)), ByKeys::Nothing);
    }
}
