//! A sentence as two leads compare it, not as either shows it.

use answer_format::whitespace;

use crate::text::nfc;

/// Characters a sentence's end may carry that do not change what it says.
fn is_trailing_mark(character: char) -> bool {
    whitespace::is_whitespace(character)
        || matches!(
            character,
            '.' | ',' | '!' | '?' | ';' | ':' | '。' | '．' | '、' | '！' | '？' | '…'
        )
}

/// `[[src:…]]` with anything but `]` inside, as the comparison drops it.
fn without_citation_marks(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    let mut at = 0;
    while let Some(offset) = text.get(at..).and_then(|rest| rest.find("[[src:")) {
        let start = at + offset;
        let inside = text.get(start + "[[src:".len()..).unwrap_or_default();
        let close = inside.find(']');
        match close.filter(|&close| {
            close > 0
                && inside
                    .get(close..)
                    .is_some_and(|rest| rest.starts_with("]]"))
        }) {
            Some(close) => {
                out.push_str(text.get(copied..start).unwrap_or_default());
                out.push(' ');
                copied = start + "[[src:".len() + close + 2;
                at = copied;
            }
            None => at = start + 1,
        }
    }
    out.push_str(text.get(copied..).unwrap_or_default());
    out
}

/// One leading list, quote or heading marker at the start of `text`, and the bytes it takes:
/// `[-*+]\s+`, `\d+[.)]\s+`, `#{1,6}\s+` or `>\s*`.
fn leading_marker(text: &str) -> Option<usize> {
    let spaces = |from: usize| {
        text.get(from..).map_or(0, |rest| {
            rest.len() - rest.trim_start_matches(whitespace::is_whitespace).len()
        })
    };
    let first = text.chars().next()?;
    let marked = match first {
        '-' | '*' | '+' => Some(1),
        '>' => return Some(1 + spaces(1)),
        '#' => {
            let hashes = text.bytes().take_while(|&byte| byte == b'#').count();
            (hashes <= 6).then_some(hashes)
        }
        _ => {
            let digits = text.bytes().take_while(u8::is_ascii_digit).count();
            let closes = text
                .get(digits..)
                .is_some_and(|rest| rest.starts_with(['.', ')']));
            (digits > 0 && closes).then_some(digits + 1)
        }
    }?;
    let gap = spaces(marked);
    (gap > 0).then_some(marked + gap)
}

/// Citations and leading list, quote or heading markers dropped, then NFC, lower case, single
/// spaces and no trailing punctuation.
pub(super) fn comparable_sentence(text: &str) -> String {
    let text = without_citation_marks(text);
    let indent = text.len() - text.trim_start_matches(whitespace::is_whitespace).len();
    let mut at = indent;
    while let Some(taken) = text.get(at..).and_then(leading_marker) {
        at += taken;
    }
    let rest = if at == indent {
        text.as_str()
    } else {
        text.get(at..).unwrap_or_default()
    };
    let collapsed = whitespace::collapse_whitespace(&nfc(rest).to_lowercase());
    collapsed.trim_end_matches(is_trailing_mark).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markers_citations_case_and_trailing_marks_do_not_count() {
        assert_eq!(
            comparable_sentence("  - > 1. Refund  restores STOCK [[src:sources/a.md#l2]]."),
            "refund restores stock"
        );
        assert_eq!(comparable_sentence("####### seven"), "####### seven");
        assert_eq!(comparable_sentence("  plain?! "), "plain");
        assert_eq!(comparable_sentence("-x"), "-x");
    }
}
