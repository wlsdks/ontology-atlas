//! JSON as a JavaScript program wrote it, made readable. A JavaScript string may hold half of a
//! UTF-16 pair, which a cut inside an emoji leaves, and `JSON.stringify` writes it as `\ud83d`.
//! `serde_json` refuses the whole text for it. Here each half that stands alone becomes U+FFFD and
//! nothing else changes; a text that has none is not copied.

use std::borrow::Cow;

/// As long as the `\uXXXX` it stands for, so no byte after it moves.
const REPLACEMENT: &[u8; 6] = b"\\ufffd";

pub fn in_json(json: &[u8]) -> Cow<'_, [u8]> {
    let mut mended = Cow::Borrowed(json);
    for half in lone_halves(json) {
        if let Some(escape) = mended.to_mut().get_mut(half..half + REPLACEMENT.len()) {
            escape.copy_from_slice(REPLACEMENT);
        }
    }
    mended
}

pub fn in_json_text(json: &str) -> Cow<'_, str> {
    match in_json(json.as_bytes()) {
        Cow::Borrowed(_) => Cow::Borrowed(json),
        Cow::Owned(mended) => Cow::Owned(String::from_utf8_lossy(&mended).into_owned()),
    }
}

/// What `read` makes of `json`, mended only after `read` refused it. For large files, where looking
/// for halves in every line is a tenth of the time it takes to read them.
pub fn read_or_mend<T, E>(json: &[u8], read: impl Fn(&[u8]) -> Result<T, E>) -> Result<T, E> {
    read(json).or_else(|refused| match in_json(json) {
        Cow::Borrowed(_) => Err(refused),
        Cow::Owned(mended) => read(&mended),
    })
}

/// Where each escape of half a pair without its other half begins.
fn lone_halves(json: &[u8]) -> impl Iterator<Item = usize> + '_ {
    let mut at = if may_hold_a_half(json) { 0 } else { json.len() };
    std::iter::from_fn(move || {
        while let Some(found) = json.get(at..).and_then(|rest| memchr::memchr(b'\\', rest)) {
            let escape = at + found;
            let after = escape + REPLACEMENT.len();
            match (half(json, escape), half(json, after)) {
                (Some(Half::High), Some(Half::Low)) => at = after + REPLACEMENT.len(),
                (Some(_), _) => {
                    at = after;
                    return Some(escape);
                }
                // The backslash and what it escapes, so `\\ud83d` is a backslash and four letters.
                (None, _) => at = escape + 2,
            }
        }
        None
    })
}

fn may_hold_a_half(json: &[u8]) -> bool {
    memchr::memmem::find_iter(json, b"\\u")
        .any(|escape| matches!(json.get(escape + 2), Some(b'd' | b'D')))
}

enum Half {
    High,
    Low,
}

/// The half of a pair the escape at `at` writes.
fn half(json: &[u8], at: usize) -> Option<Half> {
    let mut digits = json
        .get(at..at + REPLACEMENT.len())?
        .strip_prefix(b"\\u")?
        .iter()
        .map(|digit| char::from(*digit).to_digit(16));
    match digits.try_fold(0, |unit, digit| Some(unit * 16 + digit?))? {
        0xD800..=0xDBFF => Some(Half::High),
        0xDC00..=0xDFFF => Some(Half::Low),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn half_a_pair_is_replaced_and_no_other_character_is_touched() {
        for (written, read) in [
            (r"\ud83d", r"\ufffd"),
            (r"a\uDC00b", r"a\ufffdb"),
            (r"\ude00\ud83d", r"\ufffd\ufffd"),
            (r"\ud83d\ud83d\ude00", r"\ufffd\ud83d\ude00"),
            (r"\\\ud83d", r"\\\ufffd"),
            ("한 \u{1f600} \\ud83d.", "한 \u{1f600} \\ufffd."),
        ] {
            assert_eq!(in_json_text(written), read, "{written}");
        }
    }

    #[test]
    fn a_text_is_mended_only_when_it_was_refused() {
        let read = |json: &str, is_refused: fn(&[u8]) -> bool| {
            let tries = std::cell::Cell::new(0);
            let read = read_or_mend(json.as_bytes(), |json| {
                tries.set(tries.get() + 1);
                if is_refused(json) {
                    Err(())
                } else {
                    Ok(json.to_vec())
                }
            });
            (read, tries.get())
        };
        let half = r"\ud83d";
        assert_eq!(read(half, |_| false), (Ok(half.into()), 1));
        let holds_half = |json: &[u8]| json.ends_with(b"d83d");
        assert_eq!(read(half, holds_half), (Ok(br"\ufffd".to_vec()), 2));
        assert_eq!(read("cut {", |_| true), (Err(()), 1));
    }

    #[test]
    fn a_text_without_half_a_pair_is_not_copied() {
        for whole in [
            r"\u00e9\n\ud7ff",
            r"\ud83d\ude00",
            r"\\ud83d",
            r"\ud8",
            r"\ud8+1.",
            "",
        ] {
            assert!(matches!(in_json_text(whole), Cow::Borrowed(_)), "{whole}");
        }
    }
}
