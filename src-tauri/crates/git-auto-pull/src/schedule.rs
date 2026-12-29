//! When origin is asked, judged from times alone.

use atlas_contract::Moment;

const EACH_MS: i64 = 10 * 60_000;

/// Whether origin is to be asked at `now`: each ten minutes, counted from Atlas's own last try or from the
/// last fetch of another program, whichever is newer. A sleep or a closed Atlas makes one ask due, not one
/// for each it missed, and so does a clock that was set.
pub(crate) fn is_due(now: Moment, own: Option<Moment>, of_another: Option<Moment>) -> bool {
    let last = newer(own, of_another);
    last.is_none_or(|last| (now.epoch_ms() - last.epoch_ms()).abs() >= EACH_MS)
}

pub(crate) fn newer(one: Option<Moment>, other: Option<Moment>) -> Option<Moment> {
    let both = [one, other].into_iter().flatten();
    both.max_by_key(|at| at.epoch_ms())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn minute(n: i64) -> Option<Moment> {
        Moment::at_epoch_ms(1_800_000_000_000 + n * 60_000)
    }

    fn due(now: i64, own: Option<i64>, of_another: Option<i64>) -> bool {
        is_due(
            minute(now).unwrap(),
            own.and_then(minute),
            of_another.and_then(minute),
        )
    }

    #[test]
    fn it_asks_at_once_and_then_each_ten_minutes() {
        assert!(due(0, None, None));
        let mut last = None;
        let asked = (0..=60).filter(|now| {
            let is_due = due(*now, last, None);
            if is_due {
                last = Some(*now);
            }
            is_due
        });
        assert_eq!(asked.count(), 7);
    }

    #[test]
    fn the_fetch_of_another_program_counts_and_a_night_makes_one_ask() {
        assert!(!due(12, Some(0), Some(5)));
        assert!(due(15, Some(0), Some(5)));
        assert!(due(600, Some(0), None) && !due(601, Some(600), None));
        assert!(due(0, Some(300), None), "the clock was set back");
    }
}
