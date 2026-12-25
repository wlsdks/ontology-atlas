//! What a script can find of a person in a text, masked before the text is sent or kept.
//!
//! A pasted case is somebody else's words, so [`mask`] takes every number and address below out of
//! it. What a person types about their own job holds the numbers they teach on purpose ("Call us
//! at", "Pay to"), so [`mask_own_words`] takes only identity and card numbers, which no job needs.
//! Both first drop the characters nobody sees, which could stand inside a number and hide it.
//!
//! - Phone: Korean mobile, landline and `070`/`080`/`050x` numbers starting with 0, the same after
//!   `+82`, `0082` or a mobile's bare `82`; a Japanese `090`; a British mobile (`07911 123456`); a
//!   Chinese mobile, 11 digits from 13 to 19, together or in groups of 3, 4 and 4 with spaces; any
//!   other of 9 to 11 digits in three groups with spaces that starts with 0 (`03 1234 5678`), which
//!   no quantity does; a number of North America with its area code in brackets; and one of any
//!   other country written with `+`.
//! - Identity: a Korean resident registration number, six digits that are a day and seven more,
//!   together, with a dash, or with a space behind the word for it; a Chinese one of 18 characters
//!   when its check digit is right or the word for it stands before; a Japanese one of 12 digits
//!   behind its name; a number of the United States in groups of 3, 2 and 4 with dashes, in a
//!   person's own words only behind "SSN" or "social security".
//! - Card: 16 digits in fours with dashes, or 14 to 16 together or in groups when their check digit
//!   is right. Only in a case: with dots, in groups of 4, 6 and 5 with spaces, and a Chinese bank
//!   card of 17 to 19 digits that starts with 62.
//! - Account: 10 to 16 digits in three or more groups with dashes; with a word for a bank or an
//!   account just before, also in two groups, in none, or in groups with spaces; and an IBAN whose
//!   check digits are right.
//!
//! Amounts, dates, times, counts and sizes stay. What a script cannot tell apart, and so masks
//! though it need not: an order, serial or book number written like an account (`100-200-300400`),
//! like a Chinese mobile or, in groups of 3, 2 and 4, like an identity number, and a barcode that is
//! also a valid registration number. What it leaves though it is someone's: an account number
//! without dashes and without such a word (the words are Korean and English), one in groups of 3, 2
//! and 5, which is how a business registration number is written, a phone number of another country
//! without its `+` in any other form than those above (`06 12 34 56 78` is also a list of hours, `415 555 2671` three quantities), a
//! representative number (`1588-1234`), a local number without its area code, an identity number in
//! another form (`900101 1234567` alone), digits spelled as words, and any name. In a person's own
//! words an account number of 13 digits without dashes that is also a valid registration number is
//! masked too.

/// What stands where a number was. The same in every language, and never masked again.
const PHONE_MASK: &str = "***-****-****";
const EMAIL_MASK: &str = "***@***";
/// For an identity number of any country.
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
    let text = mask_ibans(&mask_emails(&without_hidden(text)));
    mask_numbers(&text, number_at)
}

/// `text`, typed by the person whose job it is, with only identity and card numbers masked.
pub(crate) fn mask_own_words(text: &str) -> String {
    mask_numbers(&without_hidden(text), |text, before| {
        Chain::readings(text)
            .iter()
            .find_map(|chain| own_number(text, before, chain))
    })
}

/// The number `text` starts with, whose first digits are `chain`, of the kinds masked in a person's
/// own words.
fn own_number(text: &str, before: &str, chain: &Chain) -> Option<Found> {
    // Banks write accounts of 14 digits, and one in ten of those has a card's check digit.
    if chain.groups == [14] && names_an_account(before) {
        return None;
    }
    let is_named = chain.groups == [3, 2, 4] && names_any(before, &US_IDENTITY_WORDS);
    identity(text, before, chain)
        .or_else(|| is_named.then_some((chain.length, REGISTRATION_MASK)))
        .or_else(|| card(text, chain))
}

/// Whether `character` shows nothing and changes nothing a reader of these languages sees: a
/// zero-width space, a soft hyphen, a mark of direction, a tag, or a mark that chooses a rare form.
fn is_hidden(character: char) -> bool {
    matches!(
        character,
        '\u{AD}' | '\u{34F}' | '\u{61C}' | '\u{180E}' | '\u{200B}' | '\u{200E}' | '\u{200F}'
            | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{2069}'
            | '\u{FEFF}' | '\u{E0000}'..='\u{E007F}' | '\u{E0100}'..='\u{E01EF}'
    )
}

/// `text` without its hidden characters. U+FE0F and a joiner between two letters or signs of
/// another script stay, since emoji and some scripts are written with them; a joiner beside a digit
/// or an ASCII character shows nothing, and would hide a number from the masks.
pub(crate) fn without_hidden(text: &str) -> String {
    let is_other_script = |beside: Option<char>| {
        beside.is_some_and(|character| !character.is_ascii() && !character.is_numeric())
    };
    let mut shown = String::with_capacity(text.len());
    let mut characters = text
        .chars()
        .filter(|&character| !is_hidden(character))
        .peekable();
    while let Some(character) = characters.next() {
        let is_joiner = matches!(character, '\u{200C}' | '\u{200D}');
        if !is_joiner
            || (is_other_script(shown.chars().next_back())
                && is_other_script(characters.peek().copied()))
        {
            shown.push(character);
        }
    }
    shown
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

/// Linear in the text: a number is tried only where a word starts, and each try reads a bounded
/// number of characters.
fn mask_ibans(text: &str) -> String {
    let mut masked = String::with_capacity(text.len());
    let mut rest = text;
    let mut in_word = false;
    while let Some(character) = rest.chars().next() {
        let found = if in_word { None } else { iban_length(rest) };
        let length = found.unwrap_or_else(|| character.len_utf8());
        masked.push_str(if found.is_some() {
            ACCOUNT_MASK
        } else {
            &rest[..length]
        });
        rest = &rest[length..];
        in_word = character.is_ascii_alphanumeric();
    }
    masked
}

/// The length of the IBAN `text` starts with: a country's two letters, two check digits and 11 to 30
/// letters and digits, together or in fours with a space between. Its check digits decide, so a word
/// behind it is not taken for a part of it.
fn iban_length(text: &str) -> Option<usize> {
    let [a, b, c, d, ..] = text.as_bytes() else {
        return None;
    };
    let is_start = [a, b].into_iter().all(u8::is_ascii_alphabetic)
        && [c, d].into_iter().all(u8::is_ascii_digit);
    if !is_start {
        return None;
    }
    let mut written: Vec<u8> = Vec::with_capacity(IBAN_LENGTH_MAX);
    let (mut rest, mut found) = (text.as_bytes(), None);
    loop {
        let word = rest
            .iter()
            .take(IBAN_LENGTH_MAX + 1)
            .take_while(|byte| byte.is_ascii_alphanumeric())
            .count();
        let (word, after) = rest.split_at(word);
        let is_whole = written.is_empty() && word.len() > 4;
        written.extend(word);
        if word.is_empty() || written.len() > IBAN_LENGTH_MAX {
            return found;
        }
        if written.len() >= 15 && has_iban_check(&written) {
            found = Some(text.len() - after.len());
        }
        rest = match after {
            [b' ', next @ ..] if !is_whole && word.len() == 4 => next,
            _ => return found,
        };
    }
}

const IBAN_LENGTH_MAX: usize = 34;

/// Whether the check digits of `iban`, letters and digits, are right (ISO 7064, 97-10).
fn has_iban_check(iban: &[u8]) -> bool {
    let (head, body) = iban.split_at(4);
    let rest = body.iter().chain(head).fold(0, |rest, byte| {
        let value = char::from(*byte).to_digit(36).unwrap_or_default();
        (rest * if value > 9 { 100 } else { 10 } + value) % 97
    });
    rest == 1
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
    Chain::readings(text)
        .iter()
        .find_map(|chain| number_of(text, before, chain))
}

/// [`number_at`], when the first digits of `text` are `chain`.
fn number_of(text: &str, before: &str, chain: &Chain) -> Option<Found> {
    let is_us_identity = chain.groups == [3, 2, 4]
        && (!goes_on_a_code(before) || names_any(before, &US_IDENTITY_WORDS));
    identity(text, before, chain)
        .or_else(|| is_us_identity.then_some((chain.length, REGISTRATION_MASK)))
        .or_else(|| Some((phone_length(text)?, PHONE_MASK)))
        .or_else(|| Some((long_card_length(text, chain)?, CARD_MASK)))
        .or_else(|| card(text, chain))
        .or_else(|| {
            let is_card = |(digits, _): &(Vec<u32>, usize)| is_card_number(digits);
            let (_, length) = joined(text, &[4; 4], |character| character == '.')
                .filter(is_card)
                .or_else(|| joined(text, &[4, 6, 5], is_space).filter(is_card))?;
            Some((length, CARD_MASK))
        })
        .or_else(|| {
            let length = if chain.is_account(before, &text[chain.length..]) {
                chain.length
            } else {
                spaced_account_length(text).filter(|_| names_a_bank(before))?
            };
            Some((length, ACCOUNT_MASK))
        })
}

/// The identity number `text` starts with, whose first digits are `chain`, of the kinds that are
/// told by the number itself or by the word for it.
fn identity(text: &str, before: &str, chain: &Chain) -> Option<Found> {
    let length = if chain.is_registration() {
        chain.length
    } else if let Some(length) = chinese_identity_length(text, before, chain) {
        length
    } else if names_any(before, &KOREAN_IDENTITY_WORDS) {
        let (digits, length) = joined(text, &[6, 7], is_space)?;
        is_registration(&digits).then_some(length)?
    } else if names_any(before, &JAPANESE_IDENTITY_WORDS) {
        let is_join = |character| is_space(character) || is_dash(character);
        joined(text, &[12], is_join)
            .or_else(|| joined(text, &[4; 3], is_join))?
            .1
    } else {
        return None;
    };
    Some((length, REGISTRATION_MASK))
}

/// 17 digits, of which the seventh to the fourteenth are a day, and a check digit that can be an `X`.
fn chinese_identity_length(text: &str, before: &str, chain: &Chain) -> Option<usize> {
    const WEIGHTS: [u32; 17] = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    let (body, last, length) = match (&chain.digits[..], &chain.groups[..]) {
        ([body @ .., last], [18]) => (body, *last, chain.length),
        (body, [17]) if text[chain.length..].starts_with(['X', 'x']) => {
            (body, 10, chain.length + 1)
        }
        _ => return None,
    };
    let sum: u32 = body
        .iter()
        .zip(WEIGHTS)
        .map(|(digit, weight)| digit * weight)
        .sum();
    let is_checked = (sum + last) % 11 == 1;
    let is_day = body.get(10..14).is_some_and(is_month_and_day);
    (is_day && (is_checked || names_any(before, &CHINESE_IDENTITY_WORDS))).then_some(length)
}

/// The card number `text` starts with, whose first digits are `chain`.
fn card(text: &str, chain: &Chain) -> Option<Found> {
    if chain.is_card() {
        return Some((chain.length, CARD_MASK));
    }
    // Four quantities can stand in fours too, so the check digit decides.
    let (digits, length) = joined(text, &[4; 4], is_space)?;
    is_card_number(&digits).then_some((length, CARD_MASK))
}

/// The length of the Chinese bank card `text` starts with, when it has more digits than any other
/// card: 17 to 19, together or in fours with spaces or dashes.
fn long_card_length(text: &str, chain: &Chain) -> Option<usize> {
    let is_card = |digits: &[u32]| digits.starts_with(&[6, 2]) && is_card_number(digits);
    if matches!(chain.groups[..], [17..=19] | [4, 4, 4, 4, 1..=3]) {
        return is_card(&chain.digits).then_some(chain.length);
    }
    (1..=3).rev().find_map(|last| {
        let (digits, length) = joined(text, &[4, 4, 4, 4, last], is_space)?;
        is_card(&digits).then_some(length)
    })
}

/// The digits `text` starts with and their length, when they stand in groups of these `sizes`, one
/// join between, and no digit follows.
fn joined(
    text: &str,
    sizes: &[usize],
    is_join: impl Fn(char) -> bool,
) -> Option<(Vec<u32>, usize)> {
    let mut digits = Vec::with_capacity(16);
    let mut rest = Reader(text);
    for (group, size) in sizes.iter().enumerate() {
        if group > 0 {
            rest = Reader(rest.0.strip_prefix(&is_join)?);
        }
        for _ in 0..*size {
            let (digit, next) = rest.digit()?;
            digits.push(digit);
            rest = next;
        }
    }
    let length = text.len() - rest.0.len();
    rest.digit().is_none().then_some((digits, length))
}

/// The length of the account number `text` starts with, its groups joined by spaces, which only a
/// word for a bank before it tells from quantities. It ends at the first group that makes ten
/// digits; a further group is taken only while no counter follows it, so an amount, a count or a day
/// behind the number is left.
fn spaced_account_length(text: &str) -> Option<usize> {
    let mut digits: Vec<u32> = Vec::with_capacity(16);
    let mut rest = Reader(text);
    let mut length = None;
    loop {
        while let Some((digit, next)) = rest.digit() {
            digits.push(digit);
            rest = next;
        }
        let after = rest.0;
        let is_last = after.chars().next().is_none_or(|next| {
            next.is_whitespace() || ".,)".contains(next) || AFTER_A_NUMBER.contains(&next)
        });
        let ends = !goes_on(after) && !is_amount(after) && (length.is_none() || is_last);
        if digits.len() > 16 || !ends {
            break;
        }
        if digits.len() >= 10 {
            length = Some(text.len() - after.len());
        }
        let next = after.strip_prefix(is_space).map(Reader);
        match next.filter(|next| next.digit().is_some()) {
            Some(next) => rest = next,
            None => break,
        }
    }
    let is_day = matches!(digits[..], [2, 0, _, _, a, b, c, d, ..] | [1, 9, _, _, a, b, c, d, ..]
        if is_month_and_day(&[a, b, c, d]));
    length.filter(|_| !is_day)
}

/// How the endings Korean writes onto a number start ("to", "is"), and no word that counts does.
const AFTER_A_NUMBER: [char; 5] = ['\u{B85C}', '\u{C73C}', '\u{C785}', '\u{C774}', '\u{C608}'];

fn is_space(character: char) -> bool {
    matches!(character, ' ' | '\u{A0}' | '\u{3000}')
}

fn is_dash(character: char) -> bool {
    matches!(
        character,
        '-' | '\u{2010}'..='\u{2015}' | '\u{2212}' | '\u{FF0D}'
    )
}

/// The most digits a [`Chain`] reads: one more than any number looked for has.
const CHAIN_DIGITS_MAX: usize = 20;

/// Groups of digits joined by single dashes, spaces around them allowed.
#[derive(Clone)]
struct Chain {
    digits: Vec<u32>,
    groups: Vec<usize>,
    /// In bytes, to the end of the last group.
    length: usize,
}

impl Chain {
    /// What the first digits of `text` can be, the longest first. A dash with a space beside it may
    /// join two groups of one number or part two numbers, so the digits before each such dash are a
    /// reading too.
    fn readings(text: &str) -> Vec<Self> {
        let mut ended_at_a_spaced_dash = Vec::new();
        let whole = Self::read(text, &mut ended_at_a_spaced_dash);
        std::iter::once(whole)
            .chain(ended_at_a_spaced_dash.into_iter().rev())
            .collect()
    }

    /// Nothing for more digits than any number has.
    fn read(text: &str, ended_at_a_spaced_dash: &mut Vec<Self>) -> Self {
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
                    // Its first groups alone could still look like a number.
                    chain.groups.clear();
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
            let next = after.strip_prefix(' ').unwrap_or(after);
            if dash.len() < rest.0.len() || next.len() < after.len() {
                ended_at_a_spaced_dash.push(chain.clone());
            }
            rest = Reader(next);
        }
    }

    fn is_registration(&self) -> bool {
        matches!(self.groups[..], [13] | [6, 7]) && is_registration(&self.digits)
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
        if !(10..=16).contains(&self.digits.len())
            || self.starts_with_day()
            || goes_on_a_code(before)
        {
            return false;
        }
        match self.groups.len() {
            1 | 2 => names_a_bank(before) && !is_amount(after),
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

/// Whether `before` ends in a letter, a dash or a sign that the digits after it go on from.
fn goes_on_a_code(before: &str) -> bool {
    before.ends_with(|character: char| {
        character.is_ascii_alphabetic() || is_dash(character) || "_#".contains(character)
    })
}

/// Whether the last group of a number is the start of a day, a time, an amount or a longer code.
fn goes_on(after: &str) -> bool {
    after.starts_with(|sign| is_dash(sign) || ".,:/".contains(sign))
        && after
            .chars()
            .nth(1)
            .is_some_and(|next| digit(next).is_some())
}

/// Whether what follows a number makes it an amount: a currency of these languages, or the word for
/// ten thousand.
fn is_amount(after: &str) -> bool {
    let after = after.trim_start();
    let word = after
        .find(|character: char| !character.is_alphabetic() && character != '\'')
        .map_or(after, |end| &after[..end]);
    after.starts_with([
        '\u{C6D0}', '\u{B9CC}', '\u{5186}', '\u{5143}', '\u{4E07}', '\u{5757}', '\u{20AC}', '$',
    ]) || [
        "won", "krw", "yen", "jpy", "yuan", "rmb", "cny", "usd", "dollars", "euros",
    ]
    .iter()
    .any(|currency| word.eq_ignore_ascii_case(currency))
}

/// Six digits that are a day and seven whose first says a century.
fn is_registration(digits: &[u32]) -> bool {
    digits.get(2..6).is_some_and(is_month_and_day)
        && digits.get(6).is_some_and(|digit| (1..=8).contains(digit))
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

/// Words that say a number after them is an account: the word for account, for a bank as every
/// bank's name ends, and names of banks written without it.
const BANK_WORDS: [&str; 13] = [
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
    "\u{CE74}\u{BC45}",
];

/// Names of banks that also start the names of other things (a messenger, bread), so they count
/// only right before the number.
const BANK_NAMES_BEFORE_A_NUMBER: [&str; 2] = ["\u{CE74}\u{CE74}\u{C624}", "\u{D1A0}\u{C2A4}"];

const KOREAN_IDENTITY_WORDS: [&str; 1] = ["\u{C8FC}\u{BBFC}"];
const JAPANESE_IDENTITY_WORDS: [&str; 2] = [
    "\u{500B}\u{4EBA}\u{756A}\u{53F7}",
    "\u{30DE}\u{30A4}\u{30CA}\u{30F3}\u{30D0}\u{30FC}",
];
const CHINESE_IDENTITY_WORDS: [&str; 2] = ["\u{8EAB}\u{4EFD}\u{8BC1}", "\u{8EAB}\u{4EFD}\u{8B49}"];
const US_IDENTITY_WORDS: [&str; 2] = ["ssn", "social security"];

/// How many characters before a number are searched for a word that says what it is.
const NEAR_A_BANK: usize = 16;
/// Enough for "social security number is: ".
const NEAR_AN_IDENTITY: usize = 32;

/// Whether one of the words for a bank or an account stands in the last few characters of `before`,
/// on the same line.
fn names_a_bank(before: &str) -> bool {
    let near = just_before(before, NEAR_A_BANK);
    let up_to_number = near.trim_end_matches([' ', ':', '(']);
    BANK_WORDS.iter().any(|word| near.contains(word))
        || BANK_NAMES_BEFORE_A_NUMBER
            .iter()
            .any(|name| up_to_number.ends_with(name))
}

/// [`names_a_bank`], and no word for a card: a bank's card carries the bank's name too.
fn names_an_account(before: &str) -> bool {
    let near = just_before(before, NEAR_A_BANK);
    names_a_bank(before)
        && !["card", "\u{CE74}\u{B4DC}"]
            .iter()
            .any(|word| near.contains(word))
}

/// Whether one of `words`, each a word for an identity number, stands shortly before the number.
fn names_any(before: &str, words: &[&str]) -> bool {
    let near = just_before(before, NEAR_AN_IDENTITY);
    words.iter().any(|word| near.contains(word))
}

/// The last `count` characters of `before` on its line, in lower case.
fn just_before(before: &str, count: usize) -> String {
    let near: String = before
        .chars()
        .rev()
        .take(count)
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
        ' ' | '\t'
            | '\u{A0}'
            | '\u{3000}'
            | '-'
            | '.'
            | '_'
            | '/'
            | '('
            | ')'
            | '\u{B7}'
            | '\u{2010}'..='\u{2015}' | '\u{2212}' | '\u{FF0D}' | '\u{200C}' | '\u{200D}'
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
        north_american(text)
            .or_else(|| british_mobile(opened))
            .or_else(|| chinese_mobile(start))
            .or_else(|| national(opened))
            .or_else(|| spaced_phone(text))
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

/// `(415) 555-2671`: neither its area code nor the three digits after it start with 0 or 1.
fn north_american(text: &str) -> Option<Reader<'_>> {
    let from_two = |number: Reader<'_>| (number.digit()?.0 > 1).then_some(());
    let area = Reader(text.strip_prefix('(')?);
    from_two(area)?;
    let number = Reader(area.digits(3)?.0.strip_prefix(')')?).gap();
    from_two(number)?;
    let end = number.digits(3)?.gap().digits(4)?;
    end.digit().is_none().then_some(end)
}

/// `07911 123456`, but `070`, which is a Korean or Japanese number.
fn british_mobile(number: Reader<'_>) -> Option<Reader<'_>> {
    let number = number.exactly(&[0, 7])?;
    if number.digit()?.0 == 0 {
        return None;
    }
    let end = number.digits(3)?.gap().digits(3)?.gap().digits(3)?;
    end.digit().is_none().then_some(end)
}

/// 11 digits together from 13 to 19, unless they are an amount.
fn chinese_mobile(number: Reader<'_>) -> Option<Reader<'_>> {
    let end = number.digits(11)?;
    (is_chinese_mobile(number) && end.digit().is_none() && !is_amount(end.0)).then_some(end)
}

fn is_chinese_mobile(number: Reader<'_>) -> bool {
    let second = number.exactly(&[1]).and_then(Reader::digit);
    second.is_some_and(|(second, _)| second >= 3)
}

/// Three groups with a space between: a Chinese mobile, or 9 to 11 digits that start with 0. An
/// amount or a day in the place of the last group makes it none.
fn spaced_phone(text: &str) -> Option<Reader<'_>> {
    const CHINESE: [[usize; 3]; 1] = [[3, 4, 4]];
    const FROM_ZERO: [[usize; 3]; 5] = [[2, 3, 4], [2, 4, 4], [3, 3, 4], [3, 4, 4], [4, 3, 4]];
    let sizes: &[[usize; 3]] = if is_chinese_mobile(Reader(text)) {
        &CHINESE
    } else if Reader(text).exactly(&[0]).is_some() {
        &FROM_ZERO
    } else {
        return None;
    };
    let (_, length) = sizes
        .iter()
        .find_map(|sizes| joined(text, sizes, is_space))?;
    let after = text.get(length..)?;
    (!goes_on(after) && !is_amount(after)).then_some(Reader(after))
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
    let is_area = matches!(first, 3..=6) || (matches!(first, 7..=9) && second == Some(0));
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
    fn a_joiner_that_makes_an_emoji_or_a_word_stays() {
        for text in [
            "\u{1F468}\u{200D}\u{1F469}",
            "\u{645}\u{6CC}\u{200C}\u{62E}",
        ] {
            assert_eq!(without_hidden(text), text);
        }
    }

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
            "010-12\u{200D}34-56\u{200C}78",
            "010-\u{200D}\u{200C}1234-5678",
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
    fn digits_after_a_spaced_dash_hide_no_number_before_it() {
        for (typed, masked) in [
            (
                "900101-1234567 - 010-1234-5678",
                "******-******* - ***-****-****",
            ),
            ("4111-1111-1111-1111 - 12/27", "****-****-****-**** - 12/27"),
            (
                "123-45-6789 - 010-1234-5678",
                "******-******* - ***-****-****",
            ),
            (
                "900101 - 1234567 - 2026-12-24",
                "******-******* - 2026-12-24",
            ),
        ] {
            assert_eq!(mask(typed), masked);
        }
        for (typed, masked) in [
            (
                "900101-1234567 - 010-1234-5678",
                "******-******* - 010-1234-5678",
            ),
            ("900101-1234567 - 3", "******-******* - 3"),
            ("4111-1111-1111-1111 - 12/27", "****-****-****-**** - 12/27"),
        ] {
            assert_eq!(mask_own_words(typed), masked);
        }
        for kept in ["2026-12-24 - 2026-12-25", "1200 - 1500", "3-4 - 5-6"] {
            assert_eq!(mask(kept), kept);
            assert_eq!(mask_own_words(kept), kept);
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

    #[test]
    fn a_number_is_masked_as_each_language_writes_it_and_the_words_around_it_stay() {
        for (word, number, mask_of) in [
            (
                "\u{500B}\u{4EBA}\u{756A}\u{53F7} ",
                "123456789018",
                REGISTRATION_MASK,
            ),
            (
                "\u{500B}\u{4EBA}\u{756A}\u{53F7}: ",
                "1234 5678 9018",
                REGISTRATION_MASK,
            ),
            (
                "\u{30DE}\u{30A4}\u{30CA}\u{30F3}\u{30D0}\u{30FC}\u{306F}",
                "1234-5678-9018",
                REGISTRATION_MASK,
            ),
            (
                "\u{8EAB}\u{4EFD}\u{8BC1}\u{53F7} ",
                "110101199003071234",
                REGISTRATION_MASK,
            ),
            ("", "110101199003071233", REGISTRATION_MASK),
            ("", "11010119900307002X", REGISTRATION_MASK),
            ("", "11010119900307002x", REGISTRATION_MASK),
            ("", "13812345678", PHONE_MASK),
            ("\u{624B}\u{673A}", "19912345678", PHONE_MASK),
            ("SSN ", "123-45-6789", REGISTRATION_MASK),
            ("", "123-45-6789", REGISTRATION_MASK),
            ("", "(415) 555-2671", PHONE_MASK),
            ("", "(212)555-0123", PHONE_MASK),
            ("", "07911 123456", PHONE_MASK),
            ("", "07911123456", PHONE_MASK),
            ("", "090 1234 5678", PHONE_MASK),
            ("", "09012345678", PHONE_MASK),
            ("", "080 1234 5678", PHONE_MASK),
            ("", "05012345678", PHONE_MASK),
            (
                "\u{C8FC}\u{BBFC}\u{BC88}\u{D638} ",
                "900101 1234567",
                REGISTRATION_MASK,
            ),
            (
                "\u{C8FC}\u{BBFC}\u{B4F1}\u{B85D}\u{BC88}\u{D638}\u{B294} ",
                "900101\u{A0}1234567",
                REGISTRATION_MASK,
            ),
            ("\u{ACC4}\u{C88C} ", "110 123 456789", ACCOUNT_MASK),
            ("\u{AD6D}\u{BBFC} ", "123456 01 012345", ACCOUNT_MASK),
            ("\u{ACC4}\u{C88C} ", "301 1234 5678 91", ACCOUNT_MASK),
            ("IBAN ", "DE89 3704 0044 0532 0130 00", ACCOUNT_MASK),
            ("", "GB29NWBK60161331926819", ACCOUNT_MASK),
            ("", "3782 822463 10005", CARD_MASK),
            ("", "4111.1111.1111.1111", CARD_MASK),
            ("\u{CE74}\u{CE74}\u{C624} ", "3333011234567", ACCOUNT_MASK),
            ("\u{D1A0}\u{C2A4}: ", "100012345678", ACCOUNT_MASK),
            ("\u{CE74}\u{BC45} ", "3333011234567", ACCOUNT_MASK),
            ("", "138 1234 5678", PHONE_MASK),
            ("", "199\u{A0}1234\u{A0}5678", PHONE_MASK),
            ("", "03 1234 5678", PHONE_MASK),
            ("", "06 6345 1234", PHONE_MASK),
            ("", "02 312 3456", PHONE_MASK),
            ("", "045 123 4567", PHONE_MASK),
            ("", "0161 496 0000", PHONE_MASK),
            ("", "098 1234 5678", PHONE_MASK),
            ("", "6222021234567890128", CARD_MASK),
            ("", "622848040256489017", CARD_MASK),
            ("", "62284804025648900", CARD_MASK),
            ("", "6222021234567894", CARD_MASK),
            ("", "6222 0212 3456 7890 128", CARD_MASK),
            ("", "6222-0212-3456-7890-128", CARD_MASK),
            ("", "6228 4804 0256 4890 0", CARD_MASK),
            ("", "6222 0212 3456 7894", CARD_MASK),
        ] {
            for after in [
                "",
                "\u{B85C} 18,000\u{C6D0}",
                " 40\u{AC1C}",
                " 2026-12-24 10:30",
                ".",
            ] {
                let around = |held: &str| format!("2026-12-24 {word}{held}{after}");
                assert_eq!(mask(&around(number)), around(mask_of));
                assert_eq!(mask(&around(mask_of)), around(mask_of));
            }
        }
    }

    #[test]
    fn an_order_a_count_or_an_amount_beside_such_a_word_stays() {
        for kept in [
            "\u{CE74}\u{CE74}\u{C624}\u{D1A1} \u{C8FC}\u{BB38} 1234567890 \u{D655}\u{C778}",
            "\u{D1A0}\u{C2A4}\u{D2B8} \u{C7AC}\u{ACE0}\u{CF54}\u{B4DC} 1234567890",
            "\u{CE74}\u{CE74}\u{C624} \u{C120}\u{BB3C} \u{C8FC}\u{BB38}\u{BC88}\u{D638} 9876543210",
            "\u{D1A0}\u{C2A4} 1000000000\u{C6D0}",
            "13812345678\u{5143}",
            "13812345678 won",
            "110101199003071234",
            "110101199013071233",
            "123456789012",
            "1234 5678 9018",
            "900101 1234567",
            "06 12 34 56 78",
            "(100) 200-3000",
            "\u{C740}\u{D589} 100 200 300 4000\u{C6D0}",
            "\u{C740}\u{D589} 2026 12 24 10 30",
            "\u{C740}\u{D589} 3000 2026-12-24 1000",
            "DE89 3704 0044 0532 0130 01",
            "AB12 3456 7890 1234",
            "3782 822463 10006",
            "4111.1111.1111.1112",
            "order 1234-5678-9012-3456-7",
            "1-23-456-7890-12-34567",
            "138 1000 2000\u{5143}",
            "150 1000 2026-12-24",
            "128 1234 5678",
            "100 2000 3000",
            "415 555 2671",
            "0900 1800",
            "09 10 1800",
            "0900 1800 2000",
            "01 1000 2026-12-24",
            "03 1000 2000\u{C6D0}",
            "6222021234567890129",
            "6222 0212 3456 7890 129",
            "6222-0212-3456-7890-129",
            "7123456789012345674",
            "6934567890128",
        ] {
            assert_eq!(mask(kept), kept);
        }
        // Longer than any number, though its first four groups look like a card's.
        assert_eq!(
            mask("1234-5678-9012-3456-7890"),
            format!("1234-{CARD_MASK}")
        );
    }

    #[test]
    fn a_character_nobody_sees_hides_no_number_and_is_gone() {
        for (typed, masked) in [
            ("010-12\u{FEFF}34-5678", PHONE_MASK),
            ("010-12\u{E0001}34-5678", PHONE_MASK),
            ("1\u{200B}10-123-456789", ACCOUNT_MASK),
            ("900101-12\u{200B}34567", REGISTRATION_MASK),
            ("kim\u{2060}@example.com", EMAIL_MASK),
            ("010\u{AD}1234\u{AD}5678", PHONE_MASK),
        ] {
            assert_eq!(mask(typed), masked, "{typed:?}");
        }
        for hidden in [
            '\u{200B}',
            '\u{2060}',
            '\u{FEFF}',
            '\u{202E}',
            '\u{2066}',
            '\u{E0041}',
            '\u{E0157}',
            '\u{200E}',
            '\u{2063}',
        ] {
            assert_eq!(
                mask_own_words(&format!("pay{hidden} 8001011{hidden}234567")),
                "pay ******-*******"
            );
        }
        // Emoji of several characters.
        let shown = "\u{1F469}\u{200D}\u{1F373} \u{2764}\u{FE0F} \u{1F1F0}\u{1F1F7}";
        assert_eq!(mask(shown), shown);
    }

    #[test]
    fn a_person_s_own_words_lose_every_identity_number_and_keep_other_countries_phones() {
        for (word, number) in [
            ("\u{500B}\u{4EBA}\u{756A}\u{53F7} ", "123456789018"),
            ("\u{500B}\u{4EBA}\u{756A}\u{53F7}: ", "1234 5678 9018"),
            (
                "\u{30DE}\u{30A4}\u{30CA}\u{30F3}\u{30D0}\u{30FC}\u{306F}",
                "1234-5678-9018",
            ),
            ("\u{8EAB}\u{4EFD}\u{8BC1}\u{53F7} ", "110101199003071234"),
            ("", "110101199003071233"),
            ("", "11010119900307002X"),
            ("", "11010119900307002x"),
            ("SSN ", "123-45-6789"),
            ("\u{C8FC}\u{BBFC}\u{BC88}\u{D638} ", "900101 1234567"),
            (
                "\u{C8FC}\u{BBFC}\u{B4F1}\u{B85D}\u{BC88}\u{D638}\u{B294} ",
                "900101\u{A0}1234567",
            ),
            ("Social Security number is ", "123-45-6789"),
        ] {
            let around = |held: &str| format!("{word}{held}, 15,000");
            assert_eq!(mask_own_words(&around(number)), around(REGISTRATION_MASK));
        }
        for kept in [
            "Part 123-45-6789",
            "(415) 555-2671",
            "138 1234 5678",
            "03 1234 5678",
            "6222021234567890128",
            "13812345678",
            "090 1234 5678",
            "\u{ACC4}\u{C88C} 110 123 456789",
            "IBAN DE89 3704 0044 0532 0130 00",
            "\u{CE74}\u{CE74}\u{C624} 3333011234567",
        ] {
            assert_eq!(mask_own_words(kept), kept);
        }
    }
}
