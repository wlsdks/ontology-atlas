//! Tickets beside each other in time, and which of them replaced the lines of which.

pub(super) mod rewrites_read;
pub(super) mod timeline;

/// With fewer lines, a pair says nothing of how the two tickets hang together.
const FEWEST_DRAWN: u32 = 10;
/// A later ticket has to have replaced one in so many of the lines the earlier one added.
const SHARE_DRAWN: u32 = 100;

/// Whether the picture draws that a later ticket replaced `lines` of the `added` lines of an earlier one. Where
/// nobody knows yet how many those are, the count of the lines decides alone.
pub(super) fn is_drawn(lines: u32, added: Option<u32>) -> bool {
    let is_enough = |added| u64::from(lines) * u64::from(SHARE_DRAWN) >= u64::from(added);
    lines >= FEWEST_DRAWN && added.is_none_or(is_enough)
}

#[cfg(test)]
mod tests {
    use super::is_drawn;

    #[test]
    fn a_pair_is_drawn_from_ten_lines_and_one_in_a_hundred_on() {
        assert!(!is_drawn(9, Some(20)) && is_drawn(10, Some(20)));
        assert!(is_drawn(10, Some(1000)) && !is_drawn(10, Some(1001)));
        assert!(!is_drawn(9, None) && is_drawn(10, None));
        assert!(is_drawn(u32::MAX, Some(u32::MAX)));
    }
}
