//! Where Moru and the panel stand over the taskbar, in pixels of the screen. The work area is the screen
//! without the taskbar, so its lower edge is the floor he stands on.

use std::time::{Duration, Instant};

/// In the pixels of a screen shown at 100 %.
const MORU: (f64, f64) = (320.0, 260.0);
/// Once he says nothing: what lies beside him can be pressed again.
const MORU_ALONE: (f64, f64) = (144.0, 124.0);
const PANEL_WIDE: f64 = 360.0;
/// Round the panel, for its shadow.
const AROUND: f64 = 12.0;
/// From the middle of the icon to his, so that he hides neither it nor the clock.
const LEFT_OF_THE_ICON: f64 = 176.0;
/// Where Windows keeps the icon out of sight.
const FROM_THE_RIGHT: f64 = 300.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Area {
    pub(super) left: f64,
    pub(super) top: f64,
    pub(super) wide: f64,
    pub(super) high: f64,
}

impl Area {
    const fn right(self) -> f64 {
        self.left + self.wide
    }

    const fn bottom(self) -> f64 {
        self.top + self.high
    }
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Screen {
    pub(super) work_area: Area,
    /// Pixels for each at 100 %.
    pub(super) scale: f64,
    pub(super) icon: Option<Area>,
}

impl Screen {
    pub(super) fn of_moru(self, has_card: bool) -> Area {
        let (wide, high) = if has_card { MORU } else { MORU_ALONE };
        let Self {
            work_area, scale, ..
        } = self;
        let middle = self.icon_middle().map_or_else(
            || FROM_THE_RIGHT.mul_add(-scale, work_area.right()),
            |icon| LEFT_OF_THE_ICON.mul_add(-scale, icon),
        );
        // He keeps his place as the card goes, so the edges are of the wide one.
        let half = MORU.0 * scale / 2.0;
        let middle = middle
            .min(work_area.right() - half)
            .max(work_area.left + half);
        Area {
            left: (wide * scale / 2.0).mul_add(-1.0, middle).round(),
            top: high.mul_add(-scale, work_area.bottom()).round(),
            wide: (wide * scale).round(),
            high: (high * scale).round(),
        }
    }

    /// `high`: of the panel itself, at 100 %.
    pub(super) fn of_the_panel(self, high: f64) -> Area {
        let Self {
            work_area, scale, ..
        } = self;
        let wide = 2.0f64.mul_add(AROUND, PANEL_WIDE) * scale;
        let high = (2.0f64.mul_add(AROUND, high) * scale).min(work_area.high);
        let right = work_area.right() - wide;
        let left = self
            .icon_middle()
            .map_or(right, |icon| icon - wide / 2.0)
            .min(right)
            .max(work_area.left);
        let is_under_the_icon = self.icon.is_some_and(|icon| icon.top < work_area.top);
        Area {
            left: left.round(),
            top: if is_under_the_icon {
                work_area.top
            } else {
                (work_area.bottom() - high).round()
            },
            wide: wide.round(),
            high: high.round(),
        }
    }

    fn icon_middle(self) -> Option<f64> {
        self.icon.map(|icon| icon.left + icon.wide / 2.0)
    }
}

/// Whether his window has room for the card: before it comes, and until it has faded.
#[derive(Debug)]
pub(super) struct Room {
    is_wide: bool,
    narrows_at: Option<Instant>,
}

impl Room {
    pub(super) const fn new(is_wide: bool) -> Self {
        Self {
            is_wide,
            narrows_at: None,
        }
    }

    pub(super) const fn narrows_at(&self) -> Option<Instant> {
        self.narrows_at
    }

    /// `true` where the window is to change now.
    pub(super) fn changes(&mut self, has_card: bool, now: Instant, fades: Duration) -> bool {
        let is_to_narrow = self.is_wide && !has_card;
        if is_to_narrow && now < *self.narrows_at.get_or_insert(now + fades) {
            return false;
        }
        self.narrows_at = None;
        std::mem::replace(&mut self.is_wide, has_card) != has_card
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_narrows_once_the_card_has_faded_and_never_under_one_that_came_back() {
        const FADES: Duration = Duration::from_millis(160);
        let (mut room, start) = (Room::new(true), Instant::now());
        let after = |millis| start + Duration::from_millis(millis);
        assert!(!room.changes(false, start, FADES));
        assert_eq!(room.narrows_at(), Some(after(160)));
        assert!(!room.changes(true, after(100), FADES), "it came back");
        assert!(!room.changes(false, after(200), FADES));
        assert!(room.changes(false, after(360), FADES));
        assert!(!room.changes(false, after(400), FADES), "once");
        assert!(room.changes(true, after(500), FADES), "at once for a card");
    }

    fn screen(scale: f64, icon_at: Option<f64>) -> Screen {
        let (wide, high) = (1920.0 * scale, 1080.0 * scale);
        Screen {
            work_area: Area {
                left: 0.0,
                top: 0.0,
                wide,
                high: 48.0f64.mul_add(-scale, high),
            },
            scale,
            icon: icon_at.map(|left| Area {
                left: left * scale,
                top: 1044.0 * scale,
                wide: 24.0 * scale,
                high: 24.0 * scale,
            }),
        }
    }

    #[test]
    fn he_stands_on_the_taskbar_beside_the_icon_and_stays_there_as_his_card_goes() {
        for scale in [1.0, 1.25, 1.5, 2.0] {
            let screen = screen(scale, Some(1700.0));
            let (says, sits) = (screen.of_moru(true), screen.of_moru(false));
            for place in [says, sits] {
                let floor = place.bottom() - screen.work_area.bottom();
                assert!(floor.abs() <= 1.0, "at {scale}");
            }
            let middle = |place: Area| place.left + place.wide / 2.0;
            assert!((middle(says) - middle(sits)).abs() <= 1.0, "at {scale}");
            assert!(says.right() <= 1700.0 * scale, "over the icon at {scale}");
        }
    }

    #[test]
    fn an_icon_windows_hides_leaves_him_and_the_panel_on_the_screen() {
        let screen = screen(1.0, None);
        for place in [screen.of_moru(true), screen.of_the_panel(400.0)] {
            assert!(place.left >= 0.0 && place.right() <= 1920.0, "{place:?}");
        }
    }

    #[test]
    fn a_taskbar_at_the_top_has_the_panel_under_it_and_a_long_one_fits() {
        let mut top = screen(1.0, Some(1900.0));
        top.work_area.top = 48.0;
        top.icon = top.icon.map(|icon| Area { top: 12.0, ..icon });
        let panel = top.of_the_panel(4_000.0);
        assert!((panel.top - 48.0).abs() < 1.0);
        assert!(panel.high <= top.work_area.high && panel.right() <= 1920.0);
    }
}
