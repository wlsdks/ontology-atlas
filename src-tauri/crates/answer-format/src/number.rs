//! Numbers as JavaScript holds and writes them: every one is a double, exact for whole numbers up
//! to 2^53. A count becomes a double, or a double a whole number, through these where one fits.

/// `Number.MAX_SAFE_INTEGER`.
pub const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;

/// `count` things as a number to divide or score by: exact below 2^53, which nothing held in memory
/// reaches; a larger count, which only a file can claim, becomes the nearest double.
#[expect(
    clippy::cast_precision_loss,
    reason = "exact for every count of things in memory, and the nearest double past 2^53"
)]
pub const fn of_count(count: usize) -> f64 {
    count as f64
}

/// The double nearest `whole`: exact up to 2^53, and past it as near as a rate or a share needs.
#[expect(
    clippy::cast_precision_loss,
    reason = "the nearest double is the answer this name promises"
)]
pub const fn nearest(whole: u64) -> f64 {
    whole as f64
}

/// `part` over `whole`, from 0 to 1: 0 when there is no whole.
pub fn share(part: usize, whole: usize) -> f64 {
    if whole == 0 {
        0.0
    } else {
        of_count(part) / of_count(whole)
    }
}

/// The whole number `number` is, when it is one a double holds exactly (`Number.isSafeInteger`).
pub fn safe_integer(number: f64) -> Option<i64> {
    #[expect(
        clippy::cast_possible_truncation,
        reason = "exact for a whole number within 2^53, which the next line holds it to"
    )]
    let whole = number as i64;
    (number.fract() == 0.0 && (-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(&whole))
        .then_some(whole)
}

/// The text `Number.prototype.toString` gives `number`, as `JSON.stringify` writes it: a whole
/// double has no fraction, `-0` is `0`, and `NaN` or an infinity, which JSON cannot hold, is
/// `null`.
pub fn text(number: f64) -> String {
    if number.is_finite() {
        ryu_js::Buffer::new().format_finite(number).to_string()
    } else {
        "null".to_string()
    }
}

/// `part` of `whole` in whole percent: rounded half up, and 100 only when nothing is missing.
/// `None` without a whole. O(1).
pub fn percent(part: u64, whole: u64) -> Option<u8> {
    if whole == 0 {
        return None;
    }
    let (part, whole) = (u128::from(part.min(whole)), u128::from(whole));
    let rounded = (200 * part + whole) / (2 * whole);
    let ceiling = if part < whole { 99 } else { 100 };
    u8::try_from(rounded.min(ceiling)).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exponents_and_long_fractions_follow_javascript() {
        assert_eq!(text(1e21), "1e+21");
        assert_eq!(text(1e-7), "1e-7");
        assert_eq!(text(123_456_789_012_345_680_000.0), "123456789012345680000");
        assert_eq!(text(0.1 + 0.2), "0.30000000000000004");
        assert_eq!(text(5e-324), "5e-324");
    }

    #[test]
    fn only_a_whole_number_a_double_holds_exactly_is_one() {
        for (number, whole) in [
            (0.0, Some(0)),
            (-0.0, Some(0)),
            (-3.0, Some(-3)),
            (9_007_199_254_740_991.0, Some(MAX_SAFE_INTEGER)),
            (-9_007_199_254_740_991.0, Some(-MAX_SAFE_INTEGER)),
            (9_007_199_254_740_992.0, None),
            (1e300, None),
            (0.5, None),
            (f64::NAN, None),
            (f64::INFINITY, None),
        ] {
            assert_eq!(safe_integer(number), whole, "{number}");
        }
    }

    #[test]
    fn a_share_of_nothing_is_nothing() {
        assert_eq!(share(3, 4), 0.75);
        assert_eq!(share(0, 0), 0.0);
        assert_eq!(nearest(u64::MAX), 18_446_744_073_709_551_616.0);
    }

    #[test]
    fn what_json_cannot_hold_is_null() {
        assert_eq!(text(f64::NAN), "null");
        assert_eq!(text(f64::INFINITY), "null");
    }
}
