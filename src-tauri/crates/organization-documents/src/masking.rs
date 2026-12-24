//! What a script can find of a person in a text, masked before the text is sent or kept.
//!
//! A pasted case is somebody else's words, so [`mask`] takes every phone number, e-mail address and
//! resident registration, card and account number out of it. What a person types about their own job
//! holds the numbers they teach on purpose ("Call us at", "Pay to"), so [`mask_own_words`] takes
//! only resident registration and card numbers, which no job needs.
//!
//! - Phone: Korean mobile, landline and `070`/`080`/`050x` numbers starting with 0, the same after
//!   `+82`, `0082` or a mobile's bare `82`, and a number of another country written with `+`.
//! - Resident registration: six digits that are a day and seven more, together or with a dash.
//! - Card: 16 digits in fours with dashes, or 14 to 16 together or in groups when their check digit
//!   is right.
//! - Account: 10 to 16 digits in three or more groups with dashes; with a word for a bank or an
//!   account just before, also in two groups or none.
//!
//! Amounts, dates, times, counts and sizes stay. What a script cannot tell apart, and so masks
//! though it need not: an order, serial or book number written like an account (`100-200-300400`),
//! and a barcode that is also a valid registration number. What it leaves though it is someone's: an
//! account number without dashes and without such a word, one in groups of 3, 2 and 5, which is how
//! a business registration number is written, a representative number (`1588-1234`), a local number
//! without its area code, digits spelled as words, and any name. In a person's own words an account
//! number of 13 digits without dashes that is also a valid registration number is masked too.

/// What stands where a number was. The same in every language, and never masked again.
const PHONE_MASK: &str = "***-****-****";
const EMAIL_MASK: &str = "***@***";
const REGISTRATION_MASK: &str = "******-*******";
const CARD_MASK: &str = "****-****-****-****";
const ACCOUNT_MASK: &str = "***-***-******";

const MASKS: [&str; 5] = [
    PHONE_MASK,
    EMAIL_MASK,
    REGISTRATION_MASK,
    CARD_MASK,
    ACCOUNT_MASK,
];

/// Whether `text` holds what stands where a number was.
pub(crate) fn holds_mask(text: &str) -> bool {
    MASKS.iter().any(|mask| text.contains(mask))
}

/// `text`, somebody else's, with everything it finds masked. Masking twice changes nothing more.
pub(crate) fn mask(text: &str) -> String {
    mask_numbers(&mask_emails(text), number_at)
}

/// `text`, typed by the person whose job it is, with only resident registration and card numbers
/// masked.
pub(crate) fn mask_own_words(text: &str) -> String {
    mask_numbers(text, |text, before| {
        let chain = Chain::read(text);
        // Banks write accounts of 14 digits, and one in ten of those has a card's check digit.
        let is_account = chain.groups == [14] && names_an_account(before);
        if is_account {
            return None;
        }
        chain.registration().or_else(|| card(text, &chain))
    })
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
fn mask_numbers(text: &str, number_at: impl Fn(&str, &str) -> Option<Found>) -> String {
    let mut masked = String::with_capacity(text.len());
    let mut rest = text;
    let mut last: Option<char> = None;
    while let Some(character) = rest.chars().next() {
        let starts = digit(character).is_some() || "+\u{FF0B}(".contains(character);
        let found = if starts && last.is_none_or(|last| digit(last).is_none()) {
            number_at(rest, &masked)
        } else {
            None
        };
        if let Some((length, mask)) = found {
            masked.push_str(mask);
            last = Some('*');
            rest = &rest[length..];
        } else {
            masked.push(character);
            rest = &rest[character.len_utf8()..];
            last = Some(character);
        }
    }
    masked
}

/// The length of a number and its mask.
type Found = (usize, &'static str);

/// The number of any kind that `text` starts with. `before` is the text up to it.
fn number_at(text: &str, before: &str) -> Option<Found> {
    let chain = Chain::read(text);
    chain
        .registration()
        .or_else(|| Some((phone_length(text)?, PHONE_MASK)))
        .or_else(|| card(text, &chain))
        .or_else(|| {
            chain
                .is_account(before, &text[chain.length..])
                .then_some((chain.length, ACCOUNT_MASK))
        })
}

/// The card number `text` starts with, whose first digits are `chain`.
fn card(text: &str, chain: &Chain) -> Option<Found> {
    if chain.is_card() {
        return Some((chain.length, CARD_MASK));
    }
    Some((spaced_card_length(text)?, CARD_MASK))
}

fn is_dash(character: char) -> bool {
    matches!(
        character,
        '-' | '\u{2010}'..='\u{2015}' | '\u{2212}' | '\u{FF0D}'
    )
}

/// The most digits a [`Chain`] reads: one more than any number looked for has.
const CHAIN_DIGITS_MAX: usize = 17;

/// Groups of digits joined by single dashes, spaces around them allowed.
struct Chain {
    digits: Vec<u32>,
    groups: Vec<usize>,
    /// In bytes, to the end of the last group; 0 for more digits than any number has.
    length: usize,
}

impl Chain {
    fn read(text: &str) -> Self {
        let mut chain = Self {
            digits: Vec::new(),
            groups: Vec::new(),
            length: 0,
        };
        let mut rest = Reader(text);
        loop {
            let before = chain.digits.len();
            while let Some((digit, next)) = rest.digit() {
                chain.digits.push(digit);
                rest = next;
                if chain.digits.len() >= CHAIN_DIGITS_MAX {
                    chain.length = 0;
                    return chain;
                }
            }
            if chain.digits.len() == before {
                return chain;
            }
            chain.groups.push(chain.digits.len() - before);
            chain.length = text.len() - rest.0.len();
            let dash = rest.0.trim_start_matches(' ');
            if rest.0.len() - dash.len() > 1 {
                return chain;
            }
            let Some(after) = dash.strip_prefix(is_dash) else {
                return chain;
            };
            rest = Reader(after.strip_prefix(' ').unwrap_or(after));
        }
    }

    /// Six digits that are a day and seven whose first says a century.
    fn is_registration(&self) -> bool {
        matches!(self.groups[..], [13] | [6, 7])
            && self.digits.get(2..6).is_some_and(is_month_and_day)
            && self
                .digits
                .get(6)
                .is_some_and(|digit| (1..=8).contains(digit))
    }

    fn registration(&self) -> Option<Found> {
        self.is_registration()
            .then_some((self.length, REGISTRATION_MASK))
    }

    fn is_card(&self) -> bool {
        match self.groups[..] {
            [4, 4, 4, 4] => !self.starts_with_day(),
            [14..=16] | [4, 6, 5] => is_card_number(&self.digits),
            _ => false,
        }
    }

    /// Not one that goes on from a letter or a dash: the rest of a day or of a code.
    fn is_account(&self, before: &str, after: &str) -> bool {
        let is_code = before.ends_with(|character: char| {
            character.is_ascii_alphabetic() || is_dash(character) || "_#".contains(character)
        });
        if !(10..=16).contains(&self.digits.len()) || self.starts_with_day() || is_code {
            return false;
        }
        match self.groups.len() {
            // An amount in words of a bank: `1000000000` and then the word for won.
            1 | 2 => {
                names_a_bank(before) && !after.trim_start().starts_with(['\u{C6D0}', '\u{B9CC}'])
            }
            _ => self.groups != [3, 2, 5],
        }
    }

    /// `2026-12-24`, `20261224` or `2026-12-24-2026-12-25`, and an order number that starts so.
    fn starts_with_day(&self) -> bool {
        let is_whole = matches!(self.groups[..], [4, 2, 2, ..] | [8, ..] | [4, 4, ..])
            || self.groups.first() > Some(&8);
        is_whole
            && matches!(self.digits.get(..2), Some([2, 0] | [1, 9]))
            && self.digits.get(4..8).is_some_and(is_month_and_day)
    }
}

fn is_month_and_day(digits: &[u32]) -> bool {
    let [a, b, c, d] = digits else {
        return false;
    };
    (1..=12).contains(&(a * 10 + b)) && (1..=31).contains(&(c * 10 + d))
}

/// Whether the digits could be a card's: a first digit cards have, and the check digit (Luhn).
fn is_card_number(digits: &[u32]) -> bool {
    let sum: u32 = digits
        .iter()
        .rev()
        .enumerate()
        .map(|(at, digit)| match (at % 2, digit * 2) {
            (0, _) => *digit,
            (_, doubled) if doubled > 9 => doubled - 9,
            (_, doubled) => doubled,
        })
        .sum();
    matches!(digits.first(), Some(3..=6 | 9)) && sum.is_multiple_of(10)
}

/// The length of a card number in four groups of four with a space between, which four quantities
/// can also be, so its check digit decides.
fn spaced_card_length(text: &str) -> Option<usize> {
    let mut digits = Vec::with_capacity(16);
    let mut rest = Reader(text);
    for group in 0..4 {
        if group > 0 {
            rest = Reader(rest.0.strip_prefix([' ', '\u{A0}'])?);
        }
        for _ in 0..4 {
            let (digit, next) = rest.digit()?;
            digits.push(digit);
            rest = next;
        }
    }
    (rest.digit().is_none() && is_card_number(&digits)).then(|| text.len() - rest.0.len())
}

/// Words that say a number after them is an account: the word for account, for a bank as every
/// bank's name ends, and names of banks written without it.
const BANK_WORDS: [&str; 12] = [
    "account",
    "bank",
    "iban",
    "\u{ACC4}\u{C88C}",
    "\u{C740}\u{D589}",
    "\u{BC45}\u{D06C}",
    "\u{B18D}\u{D611}",
    "\u{C218}\u{D611}",
    "\u{C2E0}\u{D611}",
    "\u{C6B0}\u{CCB4}\u{AD6D}",
    "\u{AD6D}\u{BBFC}",
    "\u{C2E0}\u{D55C}",
];

/// Whether one of [`BANK_WORDS`] stands in the last few characters of `before`, on the same line.
fn names_a_bank(before: &str) -> bool {
    let near = just_before(before);
    BANK_WORDS.iter().any(|word| near.contains(word))
}

/// [`names_a_bank`], and no word for a card: a bank's card carries the bank's name too.
fn names_an_account(before: &str) -> bool {
    let near = just_before(before);
    names_a_bank(before)
        && !["card", "\u{CE74}\u{B4DC}"]
            .iter()
            .any(|word| near.contains(word))
}

/// The last few characters of `before` on its line, in lower case.
fn just_before(before: &str) -> String {
    let near: String = before
        .chars()
        .rev()
        .take(16)
        .take_while(|character| *character != '\n')
        .collect();
    near.chars().rev().collect::<String>().to_lowercase()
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
            "210-297",
            "90-60-90",
            "100-200-300",
            "2026-12-24-2026-12-25",
            "2026-12-24 - 2026-12-25",
            "2026-1224-1030-0001",
            "20261224-0001-0002",
            "1000 2000 3000 4000",
            "261224 1000000",
            "ORD-110-123-456789",
            "123-45-67890",
        ] {
            assert_eq!(mask(kept), kept);
        }
    }

    #[test]
    fn registration_card_and_account_numbers_are_masked_and_the_words_around_them_stay() {
        for (number, mask_of) in [
            ("900101-1234567", REGISTRATION_MASK),
            ("9001011234567", REGISTRATION_MASK),
            ("900101 - 1234567", REGISTRATION_MASK),
            ("010203\u{2013}3234567", REGISTRATION_MASK),
            ("4111-1111-1111-1111", CARD_MASK),
            ("9410-1234-5678-9012", CARD_MASK),
            ("4111 1111 1111 1111", CARD_MASK),
            ("4111111111111111", CARD_MASK),
            ("3782-822463-10005", CARD_MASK),
            ("110-123-456789", ACCOUNT_MASK),
            ("123456-78-901234", ACCOUNT_MASK),
            ("1002-123-456789", ACCOUNT_MASK),
            ("123-456789-01-012", ACCOUNT_MASK),
            ("301-1234-5678-91", ACCOUNT_MASK),
            ("3333-01-1234567", ACCOUNT_MASK),
            ("1000-1234-5678", ACCOUNT_MASK),
        ] {
            let around =
                |held: &str| format!("2026-12-24 {held}\u{B85C} 18,000\u{C6D0} 40\u{AC1C}");
            assert_eq!(mask(&around(number)), around(mask_of), "{number}");
            assert_eq!(mask(mask_of), mask_of, "masking twice changes nothing");
        }
        for (typed, masked) in [
            (
                "\u{ACC4}\u{C88C}: 110123456789",
                "\u{ACC4}\u{C88C}: ***-***-******",
            ),
            ("Bank 110123-456789", "Bank ***-***-******"),
            (
                "\u{C740}\u{D589} 1000000000\u{C6D0}",
                "\u{C740}\u{D589} 1000000000\u{C6D0}",
            ),
            ("2026-12-24 - 010-1234-5678", "2026-12-24 - ***-****-****"),
            ("bank 20261224-0001", "bank 20261224-0001"),
            ("bank\n110123456789", "bank\n110123456789"),
        ] {
            assert_eq!(mask(typed), masked, "{typed}");
        }
    }

    #[test]
    fn a_person_s_own_words_keep_every_number_but_a_registration_and_a_card() {
        for kept in [
            "Call 010-1234-5678, (02) 1234-5678 or +82 10-1234-5678",
            "Mail hello@shop.example",
            "Pay to 110-123-456789 or 123456-12-345678",
            "\u{AD6D}\u{BBFC}\u{C740}\u{D589} 43210101234560",
            "Bank account 11012345678",
            "Call 1588-1234 before 2026-12-24, 15,000 won",
        ] {
            assert_eq!(mask_own_words(kept), kept);
        }
        for (typed, masked) in [
            (
                "Call 02-123-4567, 800101-1234567",
                "Call 02-123-4567, ******-*******",
            ),
            ("8001011234567", "******-*******"),
            ("4111-1111-1111-1111", CARD_MASK),
            ("card 4111 1111 1111 1111", "card ****-****-****-****"),
            (
                "Bank account 4111111111111111",
                "Bank account ****-****-****-****",
            ),
            ("Bank card 30569309025904", "Bank card ****-****-****-****"),
            // What reads as an account can still hold a registration number.
            ("1-800101-1234567", "1-******-*******"),
        ] {
            assert_eq!(mask_own_words(typed), masked);
            assert_eq!(mask_own_words(masked), masked);
        }
        // Without a bank's name before them the same 14 digits are a card's.
        assert_eq!(mask_own_words("30569309025904"), CARD_MASK);
        assert_eq!(
            mask_own_words("Bank account 30569309025904"),
            "Bank account 30569309025904"
        );
    }
}
