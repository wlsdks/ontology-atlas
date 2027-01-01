//! Tells a pointer that strokes him from one that only goes past or comes to press him.

use std::time::{Duration, Instant};

/// So often it turns within so long a time.
const TURNS: usize = 3;
const WITHIN: Duration = Duration::from_secs(3);
/// A hand that holds still trembles by less.
const LEAST_WAY: f64 = 6.0;

#[derive(Debug, Default)]
pub(super) struct Strokes {
    /// As far as it got the way it goes now.
    furthest: Option<f64>,
    goes_right: Option<bool>,
    turns: Vec<Instant>,
}

impl Strokes {
    /// The pointer is over him, `x` from the left. `true` once it has stroked him, and then it begins anew.
    pub(super) fn are_over(&mut self, x: f64, now: Instant) -> bool {
        let furthest = *self.furthest.get_or_insert(x);
        let is_further = match self.goes_right {
            Some(true) => x > furthest,
            Some(false) => x < furthest,
            None => false,
        };
        if is_further {
            self.furthest = Some(x);
        } else if (x - furthest).abs() >= LEAST_WAY {
            if self.goes_right.is_some() {
                self.turns.push(now);
            }
            self.goes_right = Some(x > furthest);
            self.furthest = Some(x);
        }
        self.turns.retain(|at| now.duration_since(*at) < WITHIN);
        let has_stroked = self.turns.len() >= TURNS;
        if has_stroked {
            *self = Self::default();
        }
        has_stroked
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn has_stroked(moves: impl IntoIterator<Item = f64>, each: Duration) -> bool {
        let (mut strokes, mut now) = (Strokes::default(), Instant::now());
        moves.into_iter().any(|x| {
            now += each;
            strokes.are_over(x, now)
        })
    }

    const FRAME: Duration = Duration::from_millis(16);

    #[test]
    fn a_pointer_that_goes_past_or_comes_to_press_does_not_stroke_him() {
        let past = (0..60).map(|step| f64::from(step) * 2.0);
        assert!(!has_stroked(past.clone(), FRAME));
        let there_and_back = past.clone().chain(past.rev());
        assert!(!has_stroked(there_and_back, FRAME));
        let trembles = (0..200).map(|step| f64::from(step % 3));
        assert!(!has_stroked(trembles, FRAME));
    }

    #[test]
    fn to_and_fro_over_him_does() {
        let to_and_fro = || (0..160).map(|step: i32| f64::from((step % 40 - 20).abs()) * 2.0);
        assert!(has_stroked(to_and_fro(), FRAME));
        assert!(!has_stroked(to_and_fro(), 10 * FRAME), "too slowly");
    }
}
