//! The forward scans an HTML file is read with, and the references XML and HTML spell characters
//! with. HTML is not XML (`<br>` never closes), so it is scanned for a fixed tag, never by a pattern
//! that backs up: a scan that finds no closing tag stops, so the cost is the size of the text. The
//! XML parts of a DOCX or XLSX are `office_xml`'s.
//!
//! An index is a byte offset: every tag, quote and angle bracket is ASCII, so a slice between two
//! of them is a whole piece of text.

fn is_word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

/// The text between `&` and `;` of a reference, the way an XML file spells a character.
fn reference_value(body: &str) -> Option<char> {
    match body.strip_prefix('#') {
        Some(hex) if hex.starts_with('x') => {
            let digits = &hex[1..];
            (!digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_hexdigit()))
                .then(|| {
                    u32::from_str_radix(digits, 16)
                        .ok()
                        .and_then(char::from_u32)
                })
                .flatten()
        }
        Some(decimal) => (!decimal.is_empty() && decimal.bytes().all(|byte| byte.is_ascii_digit()))
            .then(|| decimal.parse::<u32>().ok().and_then(char::from_u32))
            .flatten(),
        None => match body {
            "lt" => Some('<'),
            "gt" => Some('>'),
            "amp" => Some('&'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => None,
        },
    }
}

/// `&amp;` and its kin, and numeric references, back to characters. A reference that names no
/// character (`&#99999999;`, a half of a surrogate pair, an unknown word) stays as it was written.
pub(crate) fn decode_xml_text(text: &str) -> String {
    let mut decoded = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        decoded.push_str(&rest[..at]);
        let after = &rest[at + 1..];
        let end = after
            .bytes()
            .position(|byte| !(byte.is_ascii_alphanumeric() || byte == b'#'))
            .filter(|&end| after.as_bytes().get(end) == Some(&b';'));
        match end.and_then(|end| reference_value(&after[..end]).map(|character| (end, character))) {
            Some((end, character)) => {
                decoded.push(character);
                rest = &after[end + 1..];
            }
            None => {
                decoded.push('&');
                rest = after;
            }
        }
    }
    decoded.push_str(rest);
    decoded
}

/// The text a reference stands for, `body` being what lies between its `&` and `;`: its character,
/// or the reference as written when it names none.
pub(crate) fn reference_text(body: &str, out: &mut String) {
    match reference_value(body) {
        Some(character) => out.push(character),
        None => {
            out.push('&');
            out.push_str(body);
            out.push(';');
        }
    }
}

/// `xml` with each tag replaced by what `replace` returns for its inside (`w:t xml:space="preserve"`
/// for `<w:t xml:space="preserve">`), or dropped when it returns `None`. A `<` with no `>` before
/// the next `<` is no tag and stays.
pub(crate) fn rewrite_tags(xml: &str, replace: impl Fn(&str) -> Option<&'static str>) -> String {
    let bytes = xml.as_bytes();
    let mut out = String::with_capacity(xml.len());
    let mut copied = 0;
    let mut at = 0;
    while let Some(offset) = xml[at..].find('<') {
        let open = at + offset;
        let inside_end = bytes
            .get(open + 1..)
            .unwrap_or_default()
            .iter()
            .position(|&byte| byte == b'<' || byte == b'>')
            .map(|length| open + 1 + length);
        match inside_end {
            Some(end) if bytes.get(end) == Some(&b'>') => {
                out.push_str(&xml[copied..open]);
                if let Some(text) = replace(&xml[open + 1..end]) {
                    out.push_str(text);
                }
                copied = end + 1;
                at = end + 1;
            }
            _ => at = open + 1,
        }
    }
    out.push_str(&xml[copied..]);
    out
}

/// `html` without each `<name ...>...</name>`, a tag name in any letter case. An element with no
/// closing tag stays, because dropping the rest of the file for a missing tag would lose text.
pub(crate) fn without_elements(html: &str, name: &str) -> String {
    let lowered = html.to_ascii_lowercase();
    let open = format!("<{name}");
    let close = format!("</{name}>");
    let mut kept = String::with_capacity(html.len());
    let mut from = 0;
    loop {
        let start = find_element_start(&lowered, &open, from);
        let end =
            start.and_then(|start| lowered[start..].find(&close).map(|offset| start + offset));
        match (start, end) {
            (Some(start), Some(end)) => {
                kept.push_str(&html[from..start]);
                from = end + close.len();
            }
            _ => {
                kept.push_str(&html[from..]);
                return kept;
            }
        }
    }
}

fn find_element_start(lowered: &str, open: &str, from: usize) -> Option<usize> {
    let mut at = lowered.get(from..)?.find(open)? + from;
    loop {
        let next = lowered.as_bytes().get(at + open.len());
        if !next.is_some_and(|&byte| is_word(byte)) {
            return Some(at);
        }
        at = lowered[at + 1..].find(open)? + at + 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    /// Text made of the pieces a hostile page is made of: tags opened and never closed, references
    /// cut short, quotes and multi-byte characters.
    fn markup() -> impl Strategy<Value = String> {
        proptest::collection::vec(
            prop_oneof![
                Just("<p>"),
                Just("</p>"),
                Just("<script>"),
                Just("</script>"),
                Just("<br"),
                Just("&amp;"),
                Just("&#x"),
                Just("&#99999999;"),
                Just("&"),
                Just("<"),
                Just(">"),
                Just("/"),
                Just("\""),
                Just(" "),
                Just("\u{e9}"),
                Just("\u{1f600}"),
                Just("x"),
            ],
            0..60,
        )
        .prop_map(|pieces| pieces.concat())
    }

    proptest! {
        #[test]
        fn no_scan_grows_its_input(html in markup()) {
            prop_assert!(decode_xml_text(&html).len() <= html.len());
            prop_assert!(without_elements(&html, "script").len() <= html.len());
            prop_assert!(rewrite_tags(&html, |_| None).len() <= html.len());
        }
    }

    #[test]
    fn a_reference_that_names_no_character_stays_as_written() {
        assert_eq!(decode_xml_text("a &amp; b &#x41;&#66; &lt;"), "a & b AB <");
        for kept in [
            "&#99999999;",
            "&#xD800;",
            "&#9999999999999999999999;",
            "&nbsp;",
            "&",
            "&amp",
        ] {
            assert_eq!(decode_xml_text(kept), kept);
        }
        let mut out = String::new();
        for body in ["amp", "#x41", "#x110000", "nbsp", "a b"] {
            reference_text(body, &mut out);
        }
        assert_eq!(out, "&A&#x110000;&nbsp;&a b;");
    }

    #[test]
    fn an_element_with_no_closing_tag_stays() {
        assert_eq!(without_elements("a<SCRIPT x>b</script>c", "script"), "ac");
        assert_eq!(
            without_elements("a<scripts>b<script>c", "script"),
            "a<scripts>b<script>c"
        );
    }
}
