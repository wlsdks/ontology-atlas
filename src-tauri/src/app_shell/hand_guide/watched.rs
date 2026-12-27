//! What each look at the screen makes of the guide: whether it is in sight, beside what, how soon the next
//! look is, and when it is over.

use std::time::{Duration, Instant};

use crate::app_shell::system_calls::macos::window_list::Bounds;

/// As fast as it follows a window that moves.
pub(super) const WHILE_IT_MOVES: Duration = Duration::from_nanos(1_000_000_000 / 30);
pub(super) const AT_REST: Duration = Duration::from_millis(250);
/// One that stops for a moment in a drag moves on.
const MOVES_ON_WITHIN: Duration = Duration::from_millis(500);
/// System Settings starts, and draws its window.
const STARTS_WITHIN: Duration = Duration::from_secs(10);
const SHOWS_WITHIN: Duration = Duration::from_secs(2);
const SAYS_ALLOWED_FOR: Duration = Duration::from_secs(3);
/// Told while the person was in another app: later it would be no news.
const IS_NEWS_FOR: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Copy)]
pub(super) struct Look {
    pub(super) at: Instant,
    pub(super) is_running: bool,
    pub(super) bounds: Option<Bounds>,
    /// System Settings or Atlas is the app in front.
    pub(super) is_in_front: bool,
    pub(super) is_pointed_at: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Next {
    Unseen,
    /// Without a window it stands at the side of the screen.
    Beside(Option<Bounds>),
    SettingsQuit,
    /// It has said that the hand is allowed.
    Said,
}

#[derive(Debug)]
pub(super) struct Watched {
    began: Instant,
    has_run: bool,
    last: Option<Bounds>,
    moved_at: Option<Instant>,
    allowed: Option<Allowed>,
}

#[derive(Debug, Clone, Copy)]
struct Allowed {
    since: Instant,
    /// The person has it before them, and does not point at it, since then.
    read_since: Option<Instant>,
}

impl Watched {
    pub(super) const fn begins(now: Instant) -> Self {
        Self {
            began: now,
            has_run: false,
            last: None,
            moved_at: None,
            allowed: None,
        }
    }

    pub(super) fn is_allowed(&mut self, now: Instant) {
        self.allowed.get_or_insert(Allowed {
            since: now,
            read_since: None,
        });
    }

    pub(super) fn looks_again_in(&self, now: Instant) -> Duration {
        let moves = self.moved_at.is_some_and(|at| now - at < MOVES_ON_WITHIN);
        if moves { WHILE_IT_MOVES } else { AT_REST }
    }

    pub(super) fn sees(&mut self, look: Look) -> Next {
        self.has_run |= look.is_running;
        if let Some(bounds) = look.bounds {
            if self.last.is_some_and(|last| last != bounds) {
                self.moved_at = Some(look.at);
            }
            self.last = Some(bounds);
        }
        let stood = look.at - self.began;
        let is_shown = self.last.is_some() || stood >= SHOWS_WITHIN;
        let is_seen = look.is_in_front && is_shown;
        if let Some(allowed) = &mut self.allowed {
            let is_read = is_seen && !look.is_pointed_at;
            let read_since = is_read.then(|| allowed.read_since.unwrap_or(look.at));
            allowed.read_since = read_since;
            let is_read = read_since.is_some_and(|since| look.at - since >= SAYS_ALLOWED_FOR);
            if is_read || (!is_seen && look.at - allowed.since >= IS_NEWS_FOR) {
                return Next::Said;
            }
        } else if !look.is_running && (self.has_run || stood >= STARTS_WITHIN) {
            return Next::SettingsQuit;
        }
        if is_seen {
            Next::Beside(self.last)
        } else {
            Next::Unseen
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SETTINGS: Bounds = Bounds {
        left: 180.0,
        top: 100.0,
        width: 715.0,
        height: 500.0,
    };
    const BESIDE: Next = Next::Beside(Some(SETTINGS));

    struct Seen {
        start: Instant,
        watched: Watched,
        look: Look,
    }

    impl Seen {
        fn new() -> Self {
            let start = Instant::now();
            Self {
                start,
                watched: Watched::begins(start),
                look: Look {
                    at: start,
                    is_running: true,
                    bounds: Some(SETTINGS),
                    is_in_front: true,
                    is_pointed_at: false,
                },
            }
        }

        fn at(&mut self, ms: u64) -> Next {
            self.look.at = self.start + Duration::from_millis(ms);
            self.watched.sees(self.look)
        }
    }

    #[test]
    fn it_is_in_sight_while_system_settings_or_atlas_is_in_front() {
        let mut seen = Seen::new();
        assert_eq!(seen.at(0), BESIDE);
        seen.look.is_in_front = false;
        assert_eq!(seen.at(250), Next::Unseen);
        assert_eq!(seen.at(3_600_000), Next::Unseen, "it does not give up");
        seen.look.is_in_front = true;
        assert_eq!(seen.at(3_600_250), BESIDE);
    }

    #[test]
    fn it_waits_for_the_window_and_then_stands_without_one() {
        let mut seen = Seen::new();
        seen.look.is_running = false;
        seen.look.bounds = None;
        assert_eq!(seen.at(0), Next::Unseen, "it still starts");
        seen.look.is_running = true;
        assert_eq!(seen.at(1_900), Next::Unseen);
        assert_eq!(seen.at(2_000), Next::Beside(None));
        seen.look.bounds = Some(SETTINGS);
        assert_eq!(seen.at(2_250), BESIDE);
        seen.look.bounds = None;
        assert_eq!(seen.at(2_500), BESIDE, "it stays where the window was");
    }

    #[test]
    fn it_ends_with_system_settings_or_when_that_never_starts() {
        let mut seen = Seen::new();
        assert_eq!(seen.at(0), BESIDE);
        seen.look.is_running = false;
        seen.look.bounds = None;
        assert_eq!(seen.at(250), Next::SettingsQuit);
        let mut never = Seen::new();
        never.look.is_running = false;
        never.look.bounds = None;
        never.look.is_in_front = false;
        assert_eq!(never.at(9_900), Next::Unseen);
        assert_eq!(never.at(10_000), Next::SettingsQuit);
    }

    #[test]
    fn it_looks_often_only_while_the_window_moves() {
        let mut seen = Seen::new();
        let pace = |seen: &Seen| seen.watched.looks_again_in(seen.look.at);
        seen.at(0);
        assert_eq!(pace(&seen), AT_REST);
        seen.look.bounds = Some(Bounds {
            left: 181.0,
            ..SETTINGS
        });
        seen.at(250);
        assert_eq!(pace(&seen), WHILE_IT_MOVES);
        seen.at(740);
        assert_eq!(pace(&seen), WHILE_IT_MOVES);
        seen.at(750);
        assert_eq!(pace(&seen), AT_REST);
    }

    #[test]
    fn allowed_is_said_for_three_seconds_and_longer_while_pointed_at() {
        let mut seen = Seen::new();
        seen.at(0);
        seen.watched.is_allowed(seen.start);
        // Whoever quits System Settings after the last press still reads it.
        seen.look.is_running = false;
        seen.look.bounds = None;
        assert_eq!(seen.at(0), BESIDE);
        assert_eq!(seen.at(2_900), BESIDE);
        seen.look.is_pointed_at = true;
        assert_eq!(seen.at(30_000), BESIDE);
        seen.look.is_pointed_at = false;
        assert_eq!(seen.at(30_250), BESIDE);
        assert_eq!(seen.at(33_250), Next::Said);
    }

    #[test]
    fn allowed_that_nobody_saw_is_not_said_long_after() {
        let mut seen = Seen::new();
        seen.at(0);
        seen.look.is_in_front = false;
        seen.watched.is_allowed(seen.start);
        assert_eq!(seen.at(9_900), Next::Unseen);
        assert_eq!(seen.at(10_000), Next::Said);
    }
}
