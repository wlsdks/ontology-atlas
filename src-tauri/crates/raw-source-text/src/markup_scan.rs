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
    decode_references(text, reference_value)
}

fn decode_references(text: &str, value_of: impl Fn(&str) -> Option<char>) -> String {
    let mut decoded = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        decoded.push_str(&rest[..at]);
        let after = &rest[at + 1..];
        let end = after
            .bytes()
            .position(|byte| !(byte.is_ascii_alphanumeric() || byte == b'#'))
            .filter(|&end| after.as_bytes().get(end) == Some(&b';'));
        if let Some((end, character)) =
            end.and_then(|end| value_of(&after[..end]).map(|character| (end, character)))
        {
            decoded.push(character);
            rest = &after[end + 1..];
        } else {
            decoded.push('&');
            rest = after;
        }
    }
    decoded.push_str(rest);
    decoded
}

/// The text a reference stands for, `body` being what lies between its `&` and `;`: its character,
/// or the reference as written when it names none.
pub(crate) fn reference_text(body: &str, out: &mut String) {
    if let Some(character) = reference_value(body) {
        out.push(character);
    } else {
        out.push('&');
        out.push_str(body);
        out.push(';');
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

/// What of an HTML file no reader sees: how each piece begins and ends.
const UNSEEN: [(&str, &str); 3] = [
    ("<!--", "-->"),
    ("<script", "</script>"),
    ("<style", "</style>"),
];

/// `html` without its comments, scripts and styles, a tag name in any letter case. Whichever begins
/// first is dropped whole, so a comment that names a script opens none. One with no end stays,
/// because dropping the rest of the file for a missing tag would lose text.
pub(crate) fn without_unseen(html: &str) -> String {
    let lowered = html.to_ascii_lowercase();
    let mut kept = String::with_capacity(html.len());
    let mut copied = 0;
    let mut at = 0;
    // A closing tag that was not found once is not further on either.
    let mut never_ends = [false; UNSEEN.len()];
    while let Some(start) = lowered[at..].find('<').map(|offset| at + offset) {
        let piece = UNSEEN
            .iter()
            .zip(&mut never_ends)
            .find(|((open, _), never_ends)| !**never_ends && begins_with(&lowered[start..], open));
        at = start + 1;
        if let Some(((open, close), never_ends)) = piece {
            // `<!-->` is a whole comment: its end may share the dashes of its beginning.
            let shared = if *close == "-->" { 2 } else { 0 };
            let search_from = start + open.len() - shared;
            if let Some(offset) = lowered[search_from..].find(close) {
                kept.push_str(&html[copied..start]);
                at = search_from + offset + close.len();
                copied = at;
            } else {
                *never_ends = true;
            }
        }
    }
    kept.push_str(&html[copied..]);
    kept
}

/// Whether `rest` begins with `open`; a tag's name must also end there.
fn begins_with(rest: &str, open: &str) -> bool {
    rest.strip_prefix(open)
        .is_some_and(|after| open.ends_with('-') || !after.bytes().next().is_some_and(is_word))
}

/// The names HTML gives U+00A0 to U+00FF, in order.
const LATIN_NAMES: [&str; 96] = [
    "nbsp", "iexcl", "cent", "pound", "curren", "yen", "brvbar", "sect", "uml", "copy", "ordf",
    "laquo", "not", "shy", "reg", "macr", "deg", "plusmn", "sup2", "sup3", "acute", "micro",
    "para", "middot", "cedil", "sup1", "ordm", "raquo", "frac14", "frac12", "frac34", "iquest",
    "Agrave", "Aacute", "Acirc", "Atilde", "Auml", "Aring", "AElig", "Ccedil", "Egrave", "Eacute",
    "Ecirc", "Euml", "Igrave", "Iacute", "Icirc", "Iuml", "ETH", "Ntilde", "Ograve", "Oacute",
    "Ocirc", "Otilde", "Ouml", "times", "Oslash", "Ugrave", "Uacute", "Ucirc", "Uuml", "Yacute",
    "THORN", "szlig", "agrave", "aacute", "acirc", "atilde", "auml", "aring", "aelig", "ccedil",
    "egrave", "eacute", "ecirc", "euml", "igrave", "iacute", "icirc", "iuml", "eth", "ntilde",
    "ograve", "oacute", "ocirc", "otilde", "ouml", "divide", "oslash", "ugrave", "uacute", "ucirc",
    "uuml", "yacute", "thorn", "yuml",
];

/// The names of the marks a written page uses past U+00FF.
const MARK_NAMES: [(&str, char); 24] = [
    ("ndash", '\u{2013}'),
    ("mdash", '\u{2014}'),
    ("lsquo", '\u{2018}'),
    ("rsquo", '\u{2019}'),
    ("sbquo", '\u{201a}'),
    ("ldquo", '\u{201c}'),
    ("rdquo", '\u{201d}'),
    ("bdquo", '\u{201e}'),
    ("lsaquo", '\u{2039}'),
    ("rsaquo", '\u{203a}'),
    ("bull", '\u{2022}'),
    ("hellip", '\u{2026}'),
    ("ensp", '\u{2002}'),
    ("emsp", '\u{2003}'),
    ("thinsp", '\u{2009}'),
    ("euro", '\u{20ac}'),
    ("trade", '\u{2122}'),
    ("larr", '\u{2190}'),
    ("uarr", '\u{2191}'),
    ("rarr", '\u{2192}'),
    ("darr", '\u{2193}'),
    ("ne", '\u{2260}'),
    ("le", '\u{2264}'),
    ("ge", '\u{2265}'),
];

/// The character an HTML name stands for: XML's five, a Latin letter or sign, or a common mark.
fn html_reference_value(body: &str) -> Option<char> {
    reference_value(body).or_else(|| {
        if let Some(at) = LATIN_NAMES.iter().position(|name| *name == body) {
            return u32::try_from(at)
                .ok()
                .and_then(|at| char::from_u32(0xa0 + at));
        }
        MARK_NAMES
            .iter()
            .find(|(name, _)| *name == body)
            .map(|(_, mark)| *mark)
    })
}

/// [`decode_xml_text`], with the names HTML adds.
pub(crate) fn decode_html_text(text: &str) -> String {
    decode_references(text, html_reference_value)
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
                Just("<!--"),
                Just("-->"),
                Just("&nbsp;"),
                Just("&le;"),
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
            prop_assert!(decode_html_text(&html).len() <= html.len());
            prop_assert!(without_unseen(&html).len() <= html.len());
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
    fn what_no_reader_sees_is_dropped_and_a_piece_with_no_end_stays() {
        for (html, seen) in [
            ("a<SCRIPT x>b</script>c", "ac"),
            ("a<scripts>b<script>c", "a<scripts>b<script>c"),
            ("a<!-- <p>old</p> -->b<!-->c", "abc"),
            ("a<!-- <script> -->b<script>'<!--'</script>c", "abc"),
            ("a<!-- b<style>c</style>d", "a<!-- bd"),
        ] {
            assert_eq!(without_unseen(html), seen, "{html}");
        }
    }

    #[test]
    fn an_html_name_reads_as_its_character_and_an_unknown_one_stays() {
        assert_eq!(
            decode_html_text("5&nbsp;&euro; caf&eacute; &yuml; &le; &lt; &madeup;"),
            "5\u{a0}\u{20ac} caf\u{e9} \u{ff} \u{2264} < &madeup;"
        );
    }
}
