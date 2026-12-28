//! Words as a ticket keeps them: one line, without what may be a secret, and not too long.

use atlas_contract::Moment;
use iso_time::to_iso_string;
use masked_words::masked;

const CUT: char = '…';

pub(crate) fn kept_line(text: &str, most: usize) -> String {
    let words = masked(text);
    let line = words.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= most {
        return line;
    }
    let mut cut: String = line.chars().take(most.saturating_sub(1)).collect();
    cut.truncate(cut.trim_end().len());
    cut.push(CUT);
    cut
}

/// Now, to the second.
pub(crate) fn now() -> Moment {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    let seconds = since.map_or(0, |since| since.as_secs());
    at_seconds(i64::try_from(seconds).unwrap_or(0))
}

/// The last moment that can be written stands for a later one, which only a broken clock tells.
pub(crate) fn at_seconds(seconds: i64) -> Moment {
    let first = Moment::at_epoch_ms(0);
    let moment = Moment::at_epoch_ms(seconds.saturating_mul(1000));
    #[expect(clippy::expect_used, reason = "1970 can be written")]
    moment.or(first).expect("1970 is a moment")
}

/// `2026-12-28T09:12:44Z`.
pub(crate) fn moment_text(moment: Moment) -> String {
    let text = to_iso_string(moment.epoch_ms());
    match text.split_once('.') {
        Some((seconds, _)) => format!("{seconds}Z"),
        None => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_becomes_one_line_of_its_first_letters() {
        assert_eq!(kept_line("  two\n\nlines \t here ", 300), "two lines here");
        assert_eq!(kept_line("가나다라마", 4), "가나다…");
        assert_eq!(kept_line("ab cdef", 4), "ab…");
    }

    #[test]
    fn a_secret_is_masked_before_the_line_is_cut() {
        let token = format!("ghp_{}", "0123456789abcdefghijABCDEFGHIJ012345");
        let line = kept_line(&format!("use the token {token} to log in"), 20);
        assert!(!line.contains("ghp_0"), "{line}");
    }

    #[test]
    fn a_moment_is_written_to_the_second_and_read_back() {
        let at = at_seconds(1_766_913_164);
        assert_eq!(moment_text(at), "2025-12-28T09:12:44Z");
        assert_eq!(Moment::parse(&moment_text(at)), Some(at));
    }
}
