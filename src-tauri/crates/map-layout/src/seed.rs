//! Stable per-id seeds and the id order every pass sorts by.

use std::cmp::Ordering;
use std::f64::consts::PI;

const SEED_QUANTUM: u32 = 1024;
const FNV_OFFSET: u32 = 0x811c_9dc5;
const FNV_PRIME: u32 = 0x0100_0193;

/// The golden angle in radians, `PI * (3 - sqrt(5))`.
pub fn golden_angle() -> f64 {
    PI * (3.0 - libm::sqrt(5.0))
}

/// A stable unit value in [0, 1) per id, quantised to 1/1024 so float rounding cannot drift a
/// seed. FNV-1a over the id's UTF-16 code units, as the map hashed it in the WebView.
pub fn seed_unit(id: &str) -> f64 {
    let mut hash = FNV_OFFSET;
    for unit in id.encode_utf16() {
        hash ^= u32::from(unit);
        hash = hash.wrapping_mul(FNV_PRIME);
    }
    f64::from(hash % SEED_QUANTUM) / f64::from(SEED_QUANTUM)
}

pub fn seed_angle(id: &str) -> f64 {
    seed_unit(id) * PI * 2.0
}

/// Ids in UTF-16 code-unit order, the order the vault's ids sort in everywhere else in the app.
pub fn by_id(a: &str, b: &str) -> Ordering {
    if a.is_ascii() && b.is_ascii() {
        return a.cmp(b);
    }
    a.encode_utf16().cmp(b.encode_utf16())
}

/// `Math.hypot` of two values as ECMAScript engines compute it: scaled by the larger magnitude
/// and summed with Kahan compensation, so a distance rounds the same in every build.
pub fn hypot(x: f64, y: f64) -> f64 {
    let (a, b) = (x.abs(), y.abs());
    if a.is_infinite() || b.is_infinite() {
        return f64::INFINITY;
    }
    if a.is_nan() || b.is_nan() {
        return f64::NAN;
    }
    let max = if a > b { a } else { b };
    if max == 0.0 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    let mut compensation = 0.0_f64;
    for value in [a, b] {
        let scaled = value / max;
        let summand = scaled * scaled - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    libm::sqrt(sum) * max
}

/// A number of steps, rounds or rows worked out in floats, as the whole number it counts: its
/// fraction dropped, 0 below zero and the largest count past it.
#[expect(
    clippy::cast_sign_loss,
    reason = "nothing is counted below zero, and a float cast saturates"
)]
pub fn whole_count(count: f64) -> u32 {
    count as u32
}

/// `Math.round`: halves round toward positive infinity.
pub fn round_half_up(x: f64) -> f64 {
    let floor = libm::floor(x);
    if x - floor >= 0.5 { floor + 1.0 } else { floor }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeds_are_quantised_to_a_1024th() {
        for id in ["capability:a", "domain:b", "\u{0}hub", "element:\u{d55c}"] {
            let unit = seed_unit(id);
            assert!((0.0..1.0).contains(&unit));
            assert_eq!(unit * 1024.0, libm::floor(unit * 1024.0));
        }
    }

    #[test]
    fn ids_order_by_utf16_units_not_code_points() {
        // U+FF01 is one UTF-16 unit above every surrogate, so it sorts after U+1F600.
        assert_eq!(by_id("\u{ff01}", "\u{1f600}"), Ordering::Greater);
        assert_eq!(by_id("a", "b"), Ordering::Less);
    }

    #[test]
    fn hypot_matches_the_plain_distance_on_exact_triangles() {
        assert_eq!(hypot(3.0, 4.0), 5.0);
        assert_eq!(hypot(0.0, -2.0), 2.0);
    }
}
