//! Characters nobody sees, which make a name read as another.

/// Unicode's format characters (`Cf`), by range.
const FORMAT: [(u32, u32); 21] = [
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

pub(super) fn is_hidden(letter: char) -> bool {
    let is_break = matches!(letter, '\u{2028}' | '\u{2029}');
    let code = u32::from(letter);
    letter.is_control() || is_break || FORMAT.iter().any(|&(from, to)| (from..=to).contains(&code))
}

/// `text` on one line, without what nobody sees.
pub(super) fn one_line(text: &str) -> String {
    let lines = text.lines().map(str::trim).filter(|line| !line.is_empty());
    let words = lines.collect::<Vec<_>>().join(" ");
    let shown = words.chars().map(|letter| match letter {
        '\r' | '\u{b}' | '\u{c}' | '\u{85}' | '\u{2028}' | '\u{2029}' => ' ',
        _ => letter,
    });
    let shown: String = shown
        .filter(|&letter| letter == '\t' || !is_hidden(letter))
        .collect();
    shown.trim().to_string()
}
