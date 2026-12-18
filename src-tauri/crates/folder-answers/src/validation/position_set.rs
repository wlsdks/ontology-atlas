//! A set of documents by their place in the folder's list, small enough to send with every answer.

use serde::Serialize;

const HEX: &[u8; 16] = b"0123456789abcdef";

/// The places kept, as hexadecimal digits: each digit holds four places, the first in its lowest
/// bit, so 20,000 documents are 5,000 characters. A place past the end is not kept.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
pub struct PositionSet(String);

impl PositionSet {
    pub(super) fn of(kept: impl IntoIterator<Item = bool>) -> Self {
        let mut digits = String::new();
        let mut digit = 0_usize;
        let mut filled = 0;
        let mut push = |digit: usize| {
            if let Some(character) = HEX.get(digit) {
                digits.push(char::from(*character));
            }
        };
        for is_kept in kept {
            digit |= usize::from(is_kept) << filled;
            filled += 1;
            if filled == 4 {
                push(digit);
                (digit, filled) = (0, 0);
            }
        }
        if filled > 0 {
            push(digit);
        }
        Self(digits)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn four_places_are_one_digit_with_the_first_in_its_lowest_bit() {
        let set = |kept: &[bool]| PositionSet::of(kept.iter().copied()).0;
        assert_eq!(set(&[]), "");
        assert_eq!(set(&[true]), "1");
        assert_eq!(set(&[false, true, false, true, true]), "a1");
        assert_eq!(set(&[true; 8]), "ff");
    }
}
