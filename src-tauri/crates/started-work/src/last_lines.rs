use std::collections::VecDeque;

use masked_words::masked;

const MOST_LINES: usize = 20;
const LONGEST_LINE: usize = 300;
/// Enough for the last lines; a flood is let go as it passes.
const KEPT_BYTES: usize = 32 * 1024;

/// The end of what a program printed.
#[derive(Default)]
pub(crate) struct LastLines(VecDeque<u8>);

impl LastLines {
    pub(crate) fn hear(&mut self, bytes: &[u8]) {
        let end = bytes.len().saturating_sub(KEPT_BYTES);
        self.0.extend(bytes.get(end..).unwrap_or(bytes));
        let over = self.0.len().saturating_sub(KEPT_BYTES);
        self.0.drain(..over);
    }

    /// At most the last twenty lines, each as it would stand on a screen, without colours.
    pub(crate) fn lines(&self) -> Vec<String> {
        let bytes: Vec<u8> = self.0.iter().copied().collect();
        let text = String::from_utf8_lossy(&bytes);
        let mut lines: Vec<String> = text
            .split('\n')
            .map(as_shown)
            .filter(|line| !line.is_empty())
            .collect();
        // A hook prints what it likes, and a secret is known by the lines around it.
        let told = masked(&lines.join("\n"));
        let cut = |line: &str| line.chars().take(LONGEST_LINE).collect();
        lines = told.lines().map(cut).collect();
        lines.drain(..lines.len().saturating_sub(MOST_LINES));
        lines
    }
}

/// A line without control sequences, and of a line that was drawn over with `\r`, its last form.
fn as_shown(line: &str) -> String {
    let drawn = line.trim_end_matches('\r');
    let drawn = drawn.rsplit('\r').next().unwrap_or(drawn);
    let mut shown = String::new();
    let mut characters = drawn.chars().peekable();
    while let Some(character) = characters.next() {
        if character == '\u{1b}' {
            skip_sequence(&mut characters);
        } else if character == '\t' {
            shown.push(' ');
        } else if !character.is_control() {
            shown.push(character);
        }
    }
    shown.trim_end().to_owned()
}

/// A control sequence ends at its first letter; a title and a link end at BEL or `ESC \`.
fn skip_sequence(characters: &mut std::iter::Peekable<std::str::Chars<'_>>) {
    match characters.next() {
        Some('[') => {
            let _ = characters.find(|character| matches!(character, '@'..='~'));
        }
        Some(']') => {
            while let Some(character) = characters.next() {
                if character == '\u{7}' {
                    return;
                }
                if character == '\u{1b}' {
                    characters.next();
                    return;
                }
            }
        }
        // `ESC ( B`, by which `tput sgr0` ends bold.
        Some('(' | ')' | '*' | '+' | '#' | '%') => {
            characters.next_if(|it| it.is_ascii_digit() || it.is_ascii_uppercase());
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_flood_leaves_its_last_lines_as_a_screen_shows_them() {
        let mut heard = LastLines::default();
        for _ in 0..1_000 {
            heard.hear(&[b'x'; 5_000]);
        }
        assert!(heard.0.len() <= KEPT_BYTES);
        for number in 0..30 {
            heard.hear(format!("\n\u{1b}[31mline {number}\u{1b}[0m\r\n").as_bytes());
        }
        heard.hear("10%\r55%\r100% \u{1b}]8;;http://x\u{1b}\\끝\n".as_bytes());
        let lines = heard.lines();
        assert_eq!(lines.len(), MOST_LINES);
        assert_eq!(lines[0], "line 11");
        assert_eq!(lines[MOST_LINES - 1], "100% 끝");
        heard.hear("ㄱ".repeat(1_000).as_bytes());
        assert_eq!(heard.lines()[MOST_LINES - 1].chars().count(), LONGEST_LINE);
        assert!(LastLines::default().lines().is_empty());
    }

    #[test]
    fn a_secret_that_a_hook_printed_is_masked_before_its_line_is_cut() {
        let mut heard = LastLines::default();
        let long = "x ".repeat(145);
        heard.hear(
            format!("token=sk-madeup0123456789abcdef\n{long}sk-madeup0123456789abcdef").as_bytes(),
        );
        let told = heard.lines().join("\n");
        assert!(told.starts_with("token=••••\n"), "{told}");
        assert!(!told.contains("sk-"), "{told}");
    }

    #[test]
    fn the_end_of_bold_is_no_value() {
        let mut heard = LastLines::default();
        heard.hear("\u{1b}[1mpassword:\u{1b}(B\u{1b}[m swordfish\n".as_bytes());
        assert_eq!(heard.lines(), ["password: ••••"]);
    }
}
