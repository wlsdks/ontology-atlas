//! A project's dates, in the spellings `Date` reads alike in every JavaScript engine. A time
//! without a zone is UTC, so a folder reads the same on every computer.

use answer_format::iso_time::parse_iso;
use vault_document::frontmatter::Value;

/// Past this many milliseconds from 1970 a `Date` is invalid.
const FURTHEST: f64 = 8.64e15;

/// The moment in milliseconds since 1970; `None` for an empty value and for no date.
#[allow(
    clippy::cast_precision_loss,
    reason = "a moment `Date` can hold is below 2^53 times four, and it holds one as a double"
)]
pub(crate) fn moment(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) if *number != 0.0 && number.abs() <= FURTHEST => Some(number.trunc()),
        Value::Text(text) => written_moment(text)
            .map(|moment| moment as f64)
            .filter(|moment| moment.abs() <= FURTHEST),
        _ => None,
    }
}

fn written_moment(text: &str) -> Option<i64> {
    if let Some(moment) = parse_iso(text) {
        return Some(moment);
    }
    match text.len() {
        4 => return parse_iso(&format!("{text}-01-01")),
        7 => return parse_iso(&format!("{text}-01")),
        _ => {}
    }
    if text.starts_with(['+', '-']) {
        return far_moment(text);
    }
    let (date, time) = text
        .split_once(' ')
        .map_or((text, None), |(date, time)| (date, Some(time)));
    // `2026/1/2`, and either spelling of the date with a space before the time.
    let date = match date.split('/').collect::<Vec<_>>().as_slice() {
        [year, month, day] if year.len() == 4 => format!("{year}-{month:0>2}-{day:0>2}"),
        _ => date.to_string(),
    };
    match time {
        Some(time) => parse_iso(&format!("{date}T{time}")),
        None => parse_iso(&date),
    }
}

/// A year of six digits and a sign. The calendar repeats every 400 years, so the moment is read in
/// a year of four digits and moved by whole rounds.
fn far_moment(text: &str) -> Option<i64> {
    const ROUND_YEARS: i64 = 400;
    const ROUND_MS: i64 = 146_097 * 86_400_000;
    let (year, rest) = text.split_at_checked(7)?;
    let digits = year.get(1..)?;
    if !digits.bytes().all(|byte| byte.is_ascii_digit()) || year == "-000000" {
        return None;
    }
    let year: i64 = year.parse().ok()?;
    let near = year.rem_euclid(ROUND_YEARS) + 2000;
    let moment = match rest {
        "" => parse_iso(&format!("{near}-01-01")),
        rest if rest.len() == 3 => parse_iso(&format!("{near}{rest}-01")),
        rest => parse_iso(&format!("{near}{rest}")),
    }?;
    Some(moment + (year - near).div_euclid(ROUND_YEARS) * ROUND_MS)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Recorded from `new Date(text).getTime()` under `TZ=UTC`.
    #[test]
    fn a_written_date_is_the_moment_a_script_reads() {
        for (text, expected) in [
            ("2026-01-02", Some(1_767_312_000_000.0)),
            ("2026-01-02T03:04:05.678+09:00", Some(1_767_290_645_678.0)),
            ("2026-01", Some(1_767_225_600_000.0)),
            ("2026", Some(1_767_225_600_000.0)),
            ("2026-01-02 03:04", Some(1_767_323_040_000.0)),
            ("2026/1/2", Some(1_767_312_000_000.0)),
            ("-000001-01-01T00:00:00Z", Some(-62_198_755_200_000.0)),
            ("+275760-09-13T00:00:00.000Z", Some(8.64e15)),
            ("+275760-09-14", None),
            ("2026-13-01", None),
            ("1700000000000", None),
            ("", None),
        ] {
            assert_eq!(moment(&Value::Text(text.into())), expected, "{text}");
        }
        assert_eq!(moment(&Value::Number(1.7e12)), Some(1.7e12));
        assert_eq!(moment(&Value::Number(0.0)), None);
        assert_eq!(moment(&Value::Number(9e15)), None);
        assert_eq!(moment(&Value::Bool(true)), None);
    }
}
