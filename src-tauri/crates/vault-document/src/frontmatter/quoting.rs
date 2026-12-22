//! Quotes around a value: taking them off, the escapes inside them, and the value that opens a
//! quote it never closes.

use answer_format::whitespace::{is_whitespace, trim};

use super::javascript_number::to_number;
use super::value::Scalar;

/// `\"`, `\\`, `\n` and `\t` inside double quotes; any other backslash stays a backslash.
pub(super) fn decode_double_quoted(text: &str) -> String {
    let mut decoded = String::with_capacity(text.len());
    let mut characters = text.chars().peekable();
    while let Some(character) = characters.next() {
        if character == '\\' {
            let replacement = match characters.peek() {
                Some('"') => Some('"'),
                Some('\\') => Some('\\'),
                Some('n') => Some('\n'),
                Some('t') => Some('\t'),
                _ => None,
            };
            if let Some(replacement) = replacement {
                characters.next();
                decoded.push(replacement);
                continue;
            }
        }
        decoded.push(character);
    }
    decoded
}

fn is_quote(character: char) -> bool {
    character == '"' || character == '\''
}

/// `''` (how YAML writes one quote), `\'` and `\\` inside single quotes. The writer never writes
/// single quotes, so this serves files a person wrote.
fn decode_single_quoted(text: &str) -> String {
    let mut decoded = String::with_capacity(text.len());
    let mut characters = text.chars().peekable();
    while let Some(character) = characters.next() {
        let escapes = match character {
            '\\' => matches!(characters.peek(), Some('\'' | '\\')),
            '\'' => characters.peek() == Some(&'\''),
            _ => false,
        };
        if escapes {
            if let Some(escaped) = characters.next() {
                decoded.push(escaped);
            }
            continue;
        }
        decoded.push(character);
    }
    decoded
}

/// Takes off a wrapping pair of quotes and reverses its escapes. Text with no wrapping pair is
/// literal, not escape syntax: only one that opens with a stray quote loses it, and the one at its end.
#[must_use]
pub fn unquote(text: &str) -> String {
    let trimmed = trim(text);
    let mut characters = trimmed.chars();
    if let (Some(first), Some(last)) = (characters.next(), trimmed.chars().next_back())
        && is_quote(first)
        && first == last
        && trimmed.chars().count() >= 2
    {
        let inner = trimmed
            .get(first.len_utf8()..trimmed.len() - last.len_utf8())
            .unwrap_or_default();
        return if first == '"' {
            decode_double_quoted(inner)
        } else {
            decode_single_quoted(inner)
        };
    }
    // Bare text may end in a quoted word (`Keep "all"`), so only a value that opens with a quote
    // mark it never closes loses any.
    let Some(without_first) = text.strip_prefix(is_quote) else {
        return text.to_string();
    };
    without_first
        .strip_suffix(is_quote)
        .unwrap_or(without_first)
        .to_string()
}

/// A mapping member's value: a quoted pair is text whatever it holds, a bare `true` or `false` is
/// a boolean, and text `Number()` reads as a number is one.
pub(super) fn parse_scalar(text: &str) -> Scalar {
    let trimmed = trim(text);
    let mut characters = trimmed.chars();
    if let (Some(first), Some(last)) = (characters.next(), trimmed.chars().next_back())
        && is_quote(first)
        && first == last
        && trimmed.chars().count() >= 2
    {
        return Scalar::Text(unquote(text));
    }
    let value = unquote(text);
    if value == "true" {
        return Scalar::Bool(true);
    }
    if value == "false" {
        return Scalar::Bool(false);
    }
    if !value.is_empty()
        && let Some(number) = to_number(&value)
    {
        return Scalar::Number(number);
    }
    Scalar::Text(value)
}

/// How a top-level value fails to close the quote it opens.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum QuoteFault {
    /// The quote closes early and text follows it: `"Agents" destination`.
    ClosesEarly,
    /// The quote never closes.
    NeverCloses,
}

/// Whether the last byte closes the opening quote rather than being escaped by an odd run of
/// backslashes before it.
fn closes_with_quote(bytes: &[u8], quote: u8) -> bool {
    if bytes.len() < 2 || bytes.last() != Some(&quote) {
        return false;
    }
    let backslashes = bytes
        .iter()
        .rev()
        .skip(1)
        .take_while(|byte| **byte == b'\\')
        .count();
    backslashes % 2 == 0
}

/// A value that opens a quote it does not close as its last character: readers render the rest as
/// literal text while the node loads cleanly. Read as bytes: both quotes and the backslash are
/// ASCII, and no byte of a longer UTF-8 character equals one.
pub(super) fn quote_fault(value: &str) -> Option<QuoteFault> {
    let trimmed = trim(value).as_bytes();
    let quote = *trimmed
        .first()
        .filter(|byte| is_quote(char::from(**byte)))?;
    if closes_with_quote(trimmed, quote) {
        return None;
    }
    let mut index = 1;
    while index < trimmed.len() {
        let byte = trimmed.get(index).copied().unwrap_or_default();
        if byte == b'\\' && index + 1 < trimmed.len() {
            index += 2;
            continue;
        }
        // `''` is one quote inside single quotes, not a closer.
        if quote == b'\'' && byte == quote && trimmed.get(index + 1) == Some(&quote) {
            index += 2;
            continue;
        }
        if byte == quote {
            return Some(QuoteFault::ClosesEarly);
        }
        index += 1;
    }
    Some(QuoteFault::NeverCloses)
}

/// The value with its quote characters removed and its whitespace collapsed: what the person most
/// likely meant, offered in the repair.
pub(super) fn suggested_value(value: &str) -> String {
    let trimmed = trim(value);
    let quote = trimmed.chars().next().unwrap_or('"');
    // `''` inside single quotes was a letter of the text and stays one.
    let without_quotes = if quote == '\'' {
        let inner = trimmed.strip_prefix(quote).unwrap_or(trimmed);
        let parts: Vec<String> = inner
            .split("''")
            .map(|part| part.replace(quote, ""))
            .collect();
        parts.join("'")
    } else {
        trimmed.replace(quote, "")
    };
    let mut collapsed = String::with_capacity(without_quotes.len());
    let mut in_whitespace = false;
    for character in without_quotes.chars() {
        if is_whitespace(character) {
            if !in_whitespace {
                collapsed.push(' ');
            }
            in_whitespace = true;
        } else {
            collapsed.push(character);
            in_whitespace = false;
        }
    }
    trim(&collapsed).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The fault as read a character at a time, the way the byte reader must agree with.
    fn quote_fault_by_characters(value: &str) -> Option<QuoteFault> {
        let characters: Vec<char> = trim(value).chars().collect();
        let quote = *characters
            .first()
            .filter(|character| is_quote(**character))?;
        let escaped_backslashes = characters
            .iter()
            .rev()
            .skip(1)
            .take_while(|character| **character == '\\')
            .count();
        if characters.len() >= 2
            && characters.last() == Some(&quote)
            && escaped_backslashes % 2 == 0
        {
            return None;
        }
        let mut index = 1;
        while index < characters.len() {
            let character = characters.get(index).copied().unwrap_or_default();
            if character == '\\' && index + 1 < characters.len() {
                index += 2;
                continue;
            }
            if quote == '\'' && character == quote && characters.get(index + 1) == Some(&quote) {
                index += 2;
                continue;
            }
            if character == quote {
                return Some(QuoteFault::ClosesEarly);
            }
            index += 1;
        }
        Some(QuoteFault::NeverCloses)
    }

    #[test]
    fn the_byte_reader_finds_the_fault_the_character_reader_finds() {
        let pieces = [
            "\"",
            "'",
            "\\",
            "a",
            " ",
            "\u{ac00}",
            "\u{a0}",
            "\u{1f600}",
            "\u{feff}",
        ];
        let mut seed = 0x9E37_79B9_7F4A_7C15u64;
        for _ in 0..20_000 {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            let length = usize::try_from(seed % 9).unwrap_or(0);
            let value: String = (0..length)
                .map(|place| {
                    let pick = usize::try_from((seed >> (place * 4 + 8)) % 9).unwrap_or(0);
                    pieces.get(pick).copied().unwrap_or_default()
                })
                .collect();
            assert!(
                quote_fault(&value) == quote_fault_by_characters(&value),
                "{value:?}"
            );
        }
    }

    #[test]
    fn a_wrapping_pair_is_taken_off_and_its_escapes_reversed() {
        assert_eq!(unquote(r#""a \"b\" \\ c\n""#), "a \"b\" \\ c\n");
        assert_eq!(unquote(r"'it\'s'"), "it's");
        assert_eq!(unquote("'it''s'"), "it's");
        assert_eq!(unquote("''"), "");
        assert_eq!(unquote(r"a\nb"), r"a\nb");
        assert_eq!(unquote(r#""abc"#), "abc");
        assert_eq!(unquote("'"), "");
        assert_eq!(unquote(r#"Keep "all""#), r#"Keep "all""#);
    }

    #[test]
    fn a_quoted_pair_is_text_and_a_bare_word_is_typed() {
        assert_eq!(parse_scalar("\"12\""), Scalar::Text("12".into()));
        assert_eq!(parse_scalar("12"), Scalar::Number(12.0));
        assert_eq!(parse_scalar("true"), Scalar::Bool(true));
        assert_eq!(parse_scalar("5px"), Scalar::Text("5px".into()));
    }

    #[test]
    fn a_quote_that_does_not_close_at_the_end_is_a_fault() {
        assert!(quote_fault("\"Agents\"").is_none());
        assert!(quote_fault("'Ann's guide'").is_none());
        assert!(quote_fault("plain").is_none());
        assert!(quote_fault("\"Agents\" destination") == Some(QuoteFault::ClosesEarly));
        assert!(quote_fault("\"open") == Some(QuoteFault::NeverCloses));
        assert!(quote_fault("\"ends escaped\\\"") == Some(QuoteFault::NeverCloses));
        assert_eq!(
            suggested_value("\"Agents\"   destination"),
            "Agents destination"
        );
    }
}
