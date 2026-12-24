//! The past inquiries a person pastes: split one by one, and phone numbers and e-mail addresses
//! masked before anything is sent. An [`Inquiry`] is made only here, so what a request is built
//! from is always masked.
//!
//! Masked: Korean mobile, landline and `070`/`080`/`050x` numbers starting with 0, the same after
//! `+82`, `0082` or a mobile's bare `82`, and a number of another country written with `+`. Not
//! masked: a representative number (`1588-1234`), which is a company's and reads like a price
//! range, a local number without its area code, digits spelled as words, and account, card and
//! resident numbers. A name is not found by any script.

use std::ops::Range;

use serde::Serialize;

use crate::shape::visible_text;

/// The most inquiries one request takes: the largest number measured.
pub const INQUIRIES_MAX: usize = 24;

/// What stands where a phone number was. The same in every language, and never masked again.
const PHONE_MASK: &str = "***-****-****";
/// What stands where an e-mail address was.
const EMAIL_MASK: &str = "***@***";

/// One pasted inquiry, masked.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Inquiry {
    number: u32,
    text: String,
}

impl Inquiry {
    /// Its place in the paste, from 1.
    pub fn number(&self) -> u32 {
        self.number
    }

    pub fn text(&self) -> &str {
        &self.text
    }
}

/// A paste, read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Inquiries<'a> {
    /// The first [`INQUIRIES_MAX`].
    pub taken: Vec<Inquiry>,
    /// How many the whole paste holds.
    pub total: usize,
    /// The paste from the first inquiry not taken, byte for byte and so not masked.
    pub rest: &'a str,
}

/// Splits `paste`: empty lines separate inquiries; with none between them, each line is one.
/// Linear in the paste.
pub fn read_inquiries(paste: &str) -> Inquiries<'_> {
    let mut blocks: Vec<Range<usize>> = Vec::new();
    let mut lines: Vec<Range<usize>> = Vec::new();
    let mut after_empty = true;
    let mut at = 0;
    for line in paste.split_inclusive(['\n', '\r']) {
        let place = at..at + line.len();
        at = place.end;
        if visible_text(line).is_empty() {
            // The `\n` of a `\r\n` ends its line and is no empty line.
            let ends_line = line == "\n" && paste[..place.start].ends_with('\r');
            after_empty |= !ends_line;
            continue;
        }
        match blocks.last_mut() {
            Some(block) if !after_empty => block.end = place.end,
            _ => blocks.push(place.clone()),
        }
        lines.push(place);
        after_empty = false;
    }
    let places = if blocks.len() > 1 { blocks } else { lines };
    let text_at = |place: &Range<usize>| paste.get(place.clone()).unwrap_or_default();
    Inquiries {
        taken: places
            .iter()
            .take(INQUIRIES_MAX)
            .zip(1..)
            .map(|(place, number)| Inquiry {
                number,
                text: mask(text_at(place).trim()),
            })
            .collect(),
        total: places.len(),
        rest: places
            .get(INQUIRIES_MAX)
            .and_then(|place| paste.get(place.start..))
            .unwrap_or_default(),
    }
}

/// `text` with every phone number and e-mail address it finds masked. Masking twice changes
/// nothing more.
pub fn mask(text: &str) -> String {
    mask_phones(&mask_emails(text))
}

/// Whether a character may stand in an address written in ASCII.
fn is_address(character: char) -> bool {
    character.is_ascii_alphanumeric() || "._%+-".contains(character)
}

/// Linear in the text: each side of an `@` is read once, and never past the last mask or the next
/// `@`.
fn mask_emails(text: &str) -> String {
    let mut masked = String::with_capacity(text.len());
    let mut kept_to = 0;
    for (at, sign) in text.match_indices(['@', '\u{FF20}']) {
        // A word glued to an address in another script is not part of it, so ASCII is tried first.
        let before = &text[kept_to.min(at)..at];
        let after = &text[at + sign.len()..];
        let (Some(start), Some(length)) = (
            local_start(before, is_address).or_else(|| {
                local_start(before, |character| {
                    is_address(character) || character.is_alphanumeric()
                })
            }),
            domain_length(after, is_address).or_else(|| {
                domain_length(after, |character| {
                    is_address(character) || character.is_alphanumeric()
                })
            }),
        ) else {
            continue;
        };
        masked.push_str(&before[..start]);
        masked.push_str(EMAIL_MASK);
        kept_to = at + sign.len() + length;
    }
    masked.push_str(&text[kept_to..]);
    masked
}

/// Where the part of an address before its `@` starts in `before`.
fn local_start(before: &str, belongs: impl Fn(char) -> bool) -> Option<usize> {
    let local = before
        .char_indices()
        .rev()
        .take_while(|(_, character)| belongs(*character))
        .last()?;
    Some(local.0)
}

/// The length of the domain `after` starts with. It holds a letter, so `3@1,000` is no address;
/// a dot is not asked for, since people leave the ending out.
fn domain_length(after: &str, belongs: impl Fn(char) -> bool) -> Option<usize> {
    let end = after
        .find(|character| !belongs(character))
        .unwrap_or(after.len());
    let domain = after[..end].trim_end_matches(|character: char| !character.is_alphanumeric());
    domain.contains(char::is_alphabetic).then_some(domain.len())
}

/// Linear in the text: a number is looked for only where a run of digits starts, and each look
/// reads a bounded number of characters.
fn mask_phones(text: &str) -> String {
    let mut masked = String::with_capacity(text.len());
    let mut rest = text;
    let mut last: Option<char> = None;
    while let Some(character) = rest.chars().next() {
        let starts = digit(character).is_some() || "+\u{FF0B}(".contains(character);
        let length = if starts && last.is_none_or(|last| digit(last).is_none()) {
            phone_length(rest)
        } else {
            None
        };
        if let Some(length) = length {
            masked.push_str(PHONE_MASK);
            rest = &rest[length..];
            last = Some('*');
        } else {
            masked.push(character);
            rest = &rest[character.len_utf8()..];
            last = Some(character);
        }
    }
    masked
}

/// A digit, plain or fullwidth.
fn digit(character: char) -> Option<u32> {
    match character {
        '0'..='9' => Some(u32::from(character) - u32::from('0')),
        '\u{FF10}'..='\u{FF19}' => Some(u32::from(character) - 0xFF10),
        _ => None,
    }
}

/// What people put between the groups of a phone number, at most [`GAP_MAX`] of them.
fn is_gap(character: char) -> bool {
    matches!(
        character,
        ' ' | '\t' | '\u{A0}' | '\u{3000}' | '-' | '.' | '_' | '/' | '(' | ')' | '\u{B7}'
            | '\u{2010}'..='\u{2015}' | '\u{2212}' | '\u{FF0D}' | '\u{200B}'..='\u{200D}' | '\u{2060}'
    )
}

const GAP_MAX: usize = 3;

/// A place in a text a number is read from.
#[derive(Clone, Copy)]
struct Reader<'a>(&'a str);

impl Reader<'_> {
    fn digit(self) -> Option<(u32, Self)> {
        let character = self.0.chars().next()?;
        Some((digit(character)?, Self(&self.0[character.len_utf8()..])))
    }

    /// Past exactly `count` digits.
    fn digits(self, count: usize) -> Option<Self> {
        (0..count).try_fold(self, |reader, _| Some(reader.digit()?.1))
    }

    /// Past `digits`, each as written.
    fn exactly(self, digits: &[u32]) -> Option<Self> {
        digits.iter().try_fold(self, |reader, wanted| {
            let (found, next) = reader.digit()?;
            (found == *wanted).then_some(next)
        })
    }

    fn gap(self) -> Self {
        let length = self
            .0
            .chars()
            .take(GAP_MAX)
            .take_while(|character| is_gap(*character))
            .map(char::len_utf8)
            .sum();
        Self(&self.0[length..])
    }

    /// Past two groups, of three or four digits and of four, that no digit follows.
    fn subscriber(self) -> Option<Self> {
        [4, 3].into_iter().find_map(|count| {
            let end = self.gap().digits(count)?.gap().digits(4)?;
            end.digit().is_none().then_some(end)
        })
    }
}

/// The byte length of the phone number `text` starts with.
fn phone_length(text: &str) -> Option<usize> {
    let start = Reader(text);
    let plus = text.strip_prefix(['+', '\u{FF0B}']).map(Reader);
    let end = if let Some(number) = plus {
        number
            .exactly(&[8, 2])
            .and_then(|number| after_country(number, false))
            .or_else(|| abroad(number))
    } else {
        let opened = text.strip_prefix('(').map_or(start, Reader);
        national(opened)
            .or_else(|| after_country(opened.exactly(&[0, 0, 8, 2])?, false))
            .or_else(|| after_country(opened.exactly(&[8, 2])?, true))
    }?;
    Some(text.len() - end.0.len())
}

/// A number after Korea's country code, its leading 0 written or not.
fn after_country(number: Reader<'_>, only_mobile: bool) -> Option<Reader<'_>> {
    let number = number.gap();
    let number = number.exactly(&[0]).map_or(number, Reader::gap);
    area(number, only_mobile)
}

fn national(number: Reader<'_>) -> Option<Reader<'_>> {
    area(number.exactly(&[0])?, false)
}

/// A number from its area or mobile code, without the 0 before it.
fn area(number: Reader<'_>, only_mobile: bool) -> Option<Reader<'_>> {
    let (first, after_first) = number.digit()?;
    let (second, after_second) = match after_first.digit() {
        Some((second, after)) => (Some(second), Some(after)),
        None => (None, None),
    };
    let is_mobile = first == 1 && matches!(second, Some(0 | 1 | 6..=9));
    if is_mobile {
        return after_second?.subscriber();
    }
    if only_mobile {
        return None;
    }
    if first == 2 {
        return after_first.subscriber();
    }
    if first == 5 && second == Some(0) {
        // 050x carries a digit more; 050 alone is read as any other code.
        if let Some(end) = after_second?.digits(1).and_then(Reader::subscriber) {
            return Some(end);
        }
    }
    let is_area = matches!(first, 3..=6) || (matches!(first, 7 | 8) && second == Some(0));
    if is_area {
        after_second?.subscriber()
    } else {
        None
    }
}

/// Whether `text` starts with a day of this century or the last, its parts in any separator.
fn starts_with_day(text: Reader<'_>) -> bool {
    let year = text.exactly(&[2, 0]).or_else(|| text.exactly(&[1, 9]));
    year.and_then(|year| year.digits(2)?.gap().digits(2)?.gap().digits(2))
        .is_some_and(|end| end.digit().is_none())
}

/// A number of another country after its `+`: 10 to 15 digits, all together or its country code (at
/// most three digits) apart, so `+3000 2026-12-24` is none. A space ends it once ten digits are
/// read, so a date or an amount behind the number is left alone.
fn abroad(number: Reader<'_>) -> Option<Reader<'_>> {
    if number.digit()?.0 == 0 {
        return None;
    }
    let (mut end, mut count, mut groups) = (number, 0, 0);
    loop {
        while let Some((_, next)) = end.digit() {
            end = next;
            count += 1;
            if count > 15 {
                return None;
            }
        }
        groups += 1;
        if groups == 1 && (4..10).contains(&count) {
            return None;
        }
        let after_gap = end.gap();
        if groups == 1 && count <= 3 && starts_with_day(after_gap) {
            return None;
        }
        let gap = &end.0[..end.0.len() - after_gap.0.len()];
        let goes_on = !gap.is_empty() && after_gap.digit().is_some();
        if !goes_on || (count >= 10 && gap.contains(char::is_whitespace)) {
            return (count >= 10).then_some(end);
        }
        end = after_gap;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_phone_number_and_an_address_are_masked_and_the_words_around_them_stay() {
        for number in [
            "010-1234-5678",
            "01012345678",
            "010 1234 5678",
            "010.1234.5678",
            "010 - 1234 - 5678",
            "010\u{2013}1234\u{2013}5678",
            "\u{FF10}\u{FF11}\u{FF10}-1234-5678",
            "011-123-4567",
            "02-123-4567",
            "(02) 1234-5678",
            "0212345678",
            "031-123-4567",
            "070-1234-5678",
            "0502-123-4567",
            "0505-1234-5678",
            "+82 10-1234-5678",
            "+82-(0)10-1234-5678",
            "+821012345678",
            "+82 2 123 4567",
            "0082 10 1234 5678",
            "82-10-1234-5678",
            "+1 415-555-0123",
            "+14155550123",
            "+81 90-1234-5678",
            "+33 6 12 34 56 78",
        ] {
            assert_eq!(mask(number), PHONE_MASK, "{number}");
            // Korean writes on without a space; a day before it and an amount behind it survive.
            let glued = format!("2026-12-24 {number}\u{C73C}\u{B85C} 18,000\u{C6D0}");
            let expected = format!("2026-12-24 {PHONE_MASK}\u{C73C}\u{B85C} 18,000\u{C6D0}");
            assert_eq!(mask(&glued), expected);
            assert_eq!(mask(&expected), expected, "masking twice changes nothing");
            assert_eq!(
                mask(&format!("{number} 2026-12-24")),
                format!("{PHONE_MASK} 2026-12-24")
            );
        }
        for (typed, masked) in [
            ("kim.lee+shop@mail.example.com.", "***@***."),
            ("to kim@example", "to ***@***"),
            ("01012345678@example.com", "***@***"),
            (
                "\u{BA54}\u{C77C}kim@example.com\u{C73C}\u{B85C}",
                "\u{BA54}\u{C77C}***@***\u{C73C}\u{B85C}",
            ),
            ("\u{AE40}@\u{AC00}\u{AC8C}.\u{D55C}\u{AD6D}", "***@***"),
            ("a@b.co,c@d.co", "***@***,***@***"),
        ] {
            assert_eq!(mask(typed), masked, "{typed}");
        }
    }

    #[test]
    fn amounts_dates_counts_and_times_are_never_masked() {
        for kept in [
            "18,000\u{C6D0}",
            "12\u{C6D4} 8\u{C77C}",
            "2026-12-24",
            "2026.12.24 10:30",
            "40\u{AC1C}",
            "1,200,000",
            "1500-2000\u{C6D0}",
            "10:00-18:00",
            "0900-1800",
            "02-03 12:30",
            "2026-12-01 ~ 2026-12-24",
            "order 20261224-0001",
            "order 123456789012",
            "+30000",
            "+3000 2026-12-24",
            "+10 2026-12-24",
            "+1 2026-12-24 10:30",
            "1+1 2026-12-24",
            "3 @ 1,000",
            "3@1,000",
            "0.05",
            "1588-1234",
        ] {
            assert_eq!(mask(kept), kept);
        }
    }

    fn texts(paste: &str) -> Vec<String> {
        read_inquiries(paste)
            .taken
            .iter()
            .map(|inquiry| inquiry.text().to_string())
            .collect()
    }

    #[test]
    fn empty_lines_separate_inquiries_and_without_one_each_line_is_one() {
        assert_eq!(
            texts("one\ntwo\nthree\n\n\nfour\n \t\u{200B}\ncall 010-1234-5678\n\nfive"),
            ["one\ntwo\nthree", "four", "call ***-****-****", "five"]
        );
        assert_eq!(texts("one\r\ntwo\r\n\r\nthree"), ["one\r\ntwo", "three"]);
        for lines in ["one\ntwo", "one\r\ntwo\r\n", "\n\none\rtwo\n\n"] {
            assert_eq!(texts(lines), ["one", "two"], "{lines:?}");
        }
        assert_eq!(read_inquiries(" \n\n").total, 0);
    }

    #[test]
    fn what_is_past_the_limit_comes_back_as_it_was() {
        let many: Vec<String> = (1..=26)
            .map(|at| format!("  {at} 010-1234-5678 "))
            .collect();
        let paste = many.join("\n\n");
        let read = read_inquiries(&paste);
        assert_eq!((read.taken.len(), read.total), (INQUIRIES_MAX, 26));
        assert_eq!(read.taken[23].number(), 24);
        assert_eq!(read.rest, format!("{}\n\n{}", many[24], many[25]));
        assert_eq!(read_inquiries("one").rest, "");
    }
}
