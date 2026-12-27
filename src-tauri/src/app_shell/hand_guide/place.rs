//! Where the guide stands beside System Settings. All of it is measured from the top left corner of the
//! first screen, as macOS tells where windows are.

use objc2_foundation::NSSize;

use crate::app_shell::system_calls::macos::window_list::Bounds;

const GAP: f64 = 12.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Stands {
    /// The guide's top left corner.
    pub(super) at: (f64, f64),
    /// What the screen it stands on has free.
    pub(super) screen: Bounds,
}

/// `screens` are those parts of each screen that neither the menu bar nor the Dock takes, the one with the
/// menu bar first.
pub(super) fn beside(settings: Option<Bounds>, screens: &[Bounds], size: NSSize) -> Option<Stands> {
    let Some(settings) = settings else {
        let screen = *screens.first()?;
        let at = (
            within(
                f64::MAX,
                screen.left + GAP,
                screen.right() - GAP,
                size.width,
            ),
            within(
                screen.top + GAP,
                screen.top + GAP,
                screen.bottom() - GAP,
                size.height,
            ),
        );
        return Some(Stands { at, screen });
    };
    let own = screens
        .iter()
        .max_by(|one, other| shared(one, &settings).total_cmp(&shared(other, &settings)))?;
    let right = settings.right() + GAP;
    let left = settings.left - GAP - size.width;
    let fits = |screen: &Bounds, at: f64| {
        at >= screen.left
            && at + size.width <= screen.right()
            && settings.top < screen.bottom()
            && settings.bottom() > screen.top
    };
    let others = screens.iter().filter(|screen| *screen != own);
    let free = std::iter::once(own)
        .chain(others)
        .flat_map(|screen| [(screen, right), (screen, left)])
        .find(|(screen, at)| fits(screen, *at));
    let (screen, across) = free.unwrap_or_else(|| {
        // Nothing beside it is wide enough, so part of it is covered: the least of it.
        let is_more_on_the_right = own.right() - settings.right() >= settings.left - own.left;
        let at = if is_more_on_the_right {
            own.right() - size.width
        } else {
            own.left
        };
        (own, at)
    });
    let down = within(settings.top, screen.top, screen.bottom(), size.height);
    Some(Stands {
        at: (across, down),
        screen: *screen,
    })
}

/// As near to `at` as it stands whole between `from` and `to`; what is longer begins at `from`.
fn within(at: f64, from: f64, to: f64, length: f64) -> f64 {
    at.min(to - length).max(from)
}

fn shared(one: &Bounds, other: &Bounds) -> f64 {
    let across = one.right().min(other.right()) - one.left.max(other.left);
    let down = one.bottom().min(other.bottom()) - one.top.max(other.top);
    across.max(0.0) * down.max(0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    const GUIDE: NSSize = NSSize::new(360.0, 740.0);

    const fn at(left: f64, top: f64, width: f64, height: f64) -> Bounds {
        Bounds {
            left,
            top,
            width,
            height,
        }
    }

    fn at_beside(settings: Option<Bounds>, screens: &[Bounds], size: NSSize) -> Option<(f64, f64)> {
        beside(settings, screens, size).map(|stands| stands.at)
    }

    const SCREEN: Bounds = at(0.0, 33.0, 1512.0, 860.0);

    #[test]
    fn it_stands_on_the_right_with_a_gap_and_its_top_level() {
        let settings = at(180.0, 100.0, 715.0, 500.0);
        assert_eq!(
            at_beside(Some(settings), &[SCREEN], GUIDE),
            Some((907.0, 100.0))
        );
    }

    #[test]
    fn it_goes_up_as_far_as_it_takes_to_stand_whole() {
        let settings = at(180.0, 400.0, 715.0, 480.0);
        assert_eq!(
            at_beside(Some(settings), &[SCREEN], GUIDE),
            Some((907.0, 153.0))
        );
        let low = at(0.0, 33.0, 1512.0, 500.0);
        assert_eq!(
            at_beside(Some(settings), &[low], GUIDE),
            Some((907.0, 33.0)),
            "one taller than the screen begins at its top"
        );
    }

    #[test]
    fn it_stands_on_the_left_where_the_right_has_no_room() {
        let settings = at(780.0, 60.0, 715.0, 500.0);
        assert_eq!(
            at_beside(Some(settings), &[SCREEN], GUIDE),
            Some((408.0, 60.0))
        );
    }

    #[test]
    fn without_room_on_either_side_it_keeps_to_the_wider_one() {
        let screen = at(0.0, 33.0, 1200.0, 760.0);
        for (left, stands) in [(200.0, 840.0), (300.0, 0.0)] {
            let settings = at(left, 40.0, 715.0, 500.0);
            assert_eq!(
                at_beside(Some(settings), &[screen], GUIDE),
                Some((stands, 40.0))
            );
        }
    }

    #[test]
    fn it_stays_on_the_screen_of_the_window_or_goes_to_the_one_beside_it() {
        let second = at(1512.0, 0.0, 1920.0, 1055.0);
        let settings = at(1700.0, 100.0, 715.0, 500.0);
        let screens = [SCREEN, second];
        assert_eq!(
            at_beside(Some(settings), &screens, GUIDE),
            Some((2427.0, 100.0))
        );
        let fills_the_first = at(0.0, 33.0, 1512.0, 860.0);
        assert_eq!(
            at_beside(Some(fills_the_first), &screens, GUIDE),
            Some((1524.0, 33.0))
        );
        let above = at(0.0, -1080.0, 1920.0, 1055.0);
        let at_its_left = at(20.0, -900.0, 715.0, 500.0);
        assert_eq!(
            at_beside(Some(at_its_left), &[SCREEN, above], GUIDE),
            Some((747.0, -900.0))
        );
    }

    #[test]
    fn a_window_macos_does_not_tell_of_leaves_it_at_the_right_of_the_screen() {
        assert_eq!(at_beside(None, &[SCREEN], GUIDE), Some((1140.0, 45.0)));
        assert_eq!(at_beside(None, &[], GUIDE), None);
    }

    #[test]
    fn the_screen_it_stands_on_is_the_one_it_was_placed_by() {
        // Higher up than the first, and too low for the guide: its top is where the screen begins.
        let above = at(0.0, -600.0, 1920.0, 600.0);
        let settings = at(20.0, -500.0, 715.0, 480.0);
        let stands = beside(Some(settings), &[SCREEN, above], GUIDE);
        assert_eq!(stands.map(|stands| stands.screen), Some(above));
        let beside_the_first = at(1512.0, 200.0, 1920.0, 500.0);
        let fills_the_first = Some(SCREEN);
        let stands = beside(fills_the_first, &[SCREEN, beside_the_first], GUIDE);
        assert_eq!(stands.map(|stands| stands.screen), Some(beside_the_first));
    }
}
