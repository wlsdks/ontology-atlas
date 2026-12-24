/// A notification line longer than this is cut: the page sends an agent and a folder name.
const MAX_LINE_CHARS: usize = 160;

/// Unicode 16 general category Cf (format): bidi overrides and isolates, zero-width characters,
/// the soft hyphen, the byte-order mark and tag characters. Each can disguise a name.
const FORMAT_RANGES: &[(u32, u32)] = &[
    (0x00AD, 0x00AD),
    (0x0600, 0x0605),
    (0x061C, 0x061C),
    (0x06DD, 0x06DD),
    (0x070F, 0x070F),
    (0x0890, 0x0891),
    (0x08E2, 0x08E2),
    (0x180E, 0x180E),
    (0x200B, 0x200F),
    (0x202A, 0x202E),
    (0x2060, 0x2064),
    (0x2066, 0x206F),
    (0xFEFF, 0xFEFF),
    (0xFFF9, 0xFFFB),
    (0x110BD, 0x110BD),
    (0x110CD, 0x110CD),
    (0x13430, 0x1343F),
    (0x1BCA0, 0x1BCA3),
    (0x1D173, 0x1D17A),
    (0xE0001, 0xE0001),
    (0xE0020, 0xE007F),
];

fn is_format(c: char) -> bool {
    let code = u32::from(c);
    FORMAT_RANGES
        .iter()
        .any(|&(low, high)| (low..=high).contains(&code))
}

/// Zl and Zp: the line and paragraph separators.
fn is_line_break(c: char) -> bool {
    matches!(c, '\u{2028}' | '\u{2029}')
}

/// One line of at most `MAX_LINE_CHARS` characters: control characters and line or paragraph
/// separators become a space, format characters are dropped, and runs of spaces collapse.
pub(super) fn cleaned(text: &str) -> String {
    let mut line = String::new();
    let mut count = 0;
    let mut space = false;
    for c in text.chars() {
        if is_format(c) {
            continue;
        }
        if c.is_control() || is_line_break(c) || c.is_whitespace() {
            space = !line.is_empty();
            continue;
        }
        let needed = if space { 2 } else { 1 };
        if count + needed > MAX_LINE_CHARS {
            break;
        }
        if space {
            line.push(' ');
            space = false;
        }
        line.push(c);
        count += needed;
    }
    line
}

#[cfg(test)]
mod tests {
    use super::cleaned;

    #[test]
    fn a_notification_line_is_one_short_line() {
        assert_eq!(cleaned("  Claude\nCode\u{7}  "), "Claude Code");
        assert_eq!(cleaned(&"a".repeat(400)).chars().count(), 160);
        assert_eq!(cleaned("a\u{2028}b\u{2029}c\r\n\td"), "a b c d");
    }

    #[test]
    fn a_planted_name_loses_its_disguise() {
        // A right-to-left override turns "Codex\u{202E}gpj.exe" around on screen.
        assert_eq!(cleaned("Codex\u{202E}gpj.exe"), "Codexgpj.exe");
        assert_eq!(cleaned("Clau\u{200B}de\u{200D}\u{2060}"), "Claude");
        assert_eq!(cleaned("\u{FEFF}\u{2066}Atlas\u{2069}"), "Atlas");
        assert_eq!(cleaned("Atlas\u{E0041}\u{E007F}"), "Atlas");
        assert_eq!(cleaned("\u{00AD}\u{061C}\u{180E}"), "");
    }

    #[test]
    fn the_cut_keeps_whole_characters() {
        let line = cleaned(&format!("{} {}", "é".repeat(159), "tail"));
        assert_eq!(line.chars().count(), 159);
    }
}
