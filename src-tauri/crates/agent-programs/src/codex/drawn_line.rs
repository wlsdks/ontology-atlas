//! Reads what Codex drew, to say whether its input line is there and what stands in it. What it does not know
//! for certain it calls not found.
//!
//! It knows the drawing that Codex's own tests hold (`rust-v0.180.0`): a line that begins with `›` at the left
//! edge, what follows of the message below it, two columns in, an empty row, and then a line or two of notes.
//! Its lists begin the chosen row with the same sign. It was held against no Codex that ran.

use agent_talk::program::{DrawnCell, DrawnRow, InputLine, Look};

const PROMPT: &str = "› ";
/// Above so many letters Codex draws a mark in the place of what is pasted.
const PASTED_LETTERS: usize = 1000;

/// `[Pasted Content 1024 chars]`, with ` #2` behind it for a second one as long, and all without spaces.
pub(super) fn is_a_mark_for(words: &str, message: &str) -> bool {
    let letters = message.chars().count();
    let mark = format!("[PastedContent{letters}chars]");
    letters > PASTED_LETTERS && words == mark
}

pub(super) fn input_line(rows: &[DrawnRow<'_>]) -> InputLine {
    let texts: Vec<String> = rows.iter().map(DrawnRow::text).collect();
    // The lowest alone: Codex draws what was said before in the same way.
    let place = texts.iter().rposition(|text| text.starts_with(PROMPT));
    let line = place.and_then(|place| Some((texts.get(place..)?, rows.get(place..)?)));
    let Some(((first, below), (first_cells, _))) =
        line.and_then(|(texts, rows)| texts.split_first().zip(rows.split_first()))
    else {
        return InputLine {
            look: Look::NotFound,
            listed: 0,
        };
    };
    let words = first.trim_start_matches(PROMPT);
    let more = before_the_notes(below);
    let look = if begins_with_a_number(words) || below.iter().any(|text| takes_keys(text)) {
        Look::Menu
    } else if !below.iter().all(|text| is_indented(text)) {
        Look::NotFound
    } else if is_a_placeholder(first_cells) && more.iter().all(|text| is_blank(text)) {
        Look::EmptyLine
    } else {
        let more = more.iter().map(String::as_str);
        Look::Words(std::iter::once(words).chain(more).collect())
    };
    let listed = below
        .iter()
        .filter(|text| text.trim_start().starts_with('/'));
    InputLine {
        look,
        listed: listed.count(),
    }
}

/// What of `below` is still of the message: all before the empty row above the last group.
fn before_the_notes(below: &[String]) -> &[String] {
    let end = below.iter().rposition(|text| !is_blank(text));
    let drawn = end.and_then(|end| below.get(..=end)).unwrap_or_default();
    let gap = drawn.iter().rposition(|text| is_blank(text));
    gap.and_then(|gap| drawn.get(..gap)).unwrap_or(drawn)
}

fn is_blank(text: &str) -> bool {
    text.trim().is_empty()
}

fn is_indented(text: &str) -> bool {
    is_blank(text) || text.starts_with("  ")
}

/// As the rows of its questions do. A message of the person's that does so too is then typed by nobody else.
fn begins_with_a_number(words: &str) -> bool {
    let rest = words.trim_start_matches(|letter: char| letter.is_ascii_digit());
    rest.len() < words.len() && rest.starts_with(". ")
}

/// Whether it says which keys take or leave a list, as `enter confirm · esc skip`.
fn takes_keys(text: &str) -> bool {
    text.contains("enter ") && text.contains("esc ")
}

/// Nothing the person typed: all of it is dim, and the cursor may stand on its first letter.
fn is_a_placeholder(row: &DrawnRow<'_>) -> bool {
    let typed = row.0.get(1..).unwrap_or_default();
    let is_drawn = |cell: &&DrawnCell<'_>| !cell.letter.trim().is_empty();
    let mut drawn = typed.iter().filter(is_drawn);
    let begins = drawn
        .next()
        .is_none_or(|first| first.is_dim || first.is_inverse);
    begins && drawn.all(|cell| cell.is_dim)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A letter between two `~` is dim.
    fn look(screen: &[&str]) -> (Look, usize) {
        let rows: Vec<Vec<(String, bool)>> = screen
            .iter()
            .map(|row| {
                let mut is_dim = false;
                let mut cells = Vec::new();
                for letter in row.chars() {
                    if letter == '~' {
                        is_dim = !is_dim;
                    } else {
                        cells.push((letter.to_string(), is_dim));
                    }
                }
                cells
            })
            .collect();
        let rows: Vec<DrawnRow<'_>> = rows
            .iter()
            .map(|row| {
                let cells = row.iter().map(|(letter, is_dim)| DrawnCell {
                    letter,
                    ends_a_wide_letter: false,
                    is_dim: *is_dim,
                    is_inverse: false,
                });
                DrawnRow(cells.collect())
            })
            .collect();
        let InputLine { look, listed } = input_line(&rows);
        (look, listed)
    }

    /// The rows are those of Codex's own snapshots.
    #[test]
    fn its_input_line_is_told_from_its_lists_and_from_what_was_said() {
        const NOTES: [&str; 2] = [
            "~  GPT-5.6-Sol default · /tmp/project~",
            "~  tab to queue message~",
        ];
        let with = |line: &[&str]| {
            let above = [
                "› Look at the lamps",
                "",
                "• Investigating (0s • esc to interrupt)",
                "",
            ];
            let screen: Vec<&str> = above
                .iter()
                .chain(line)
                .chain(&[""])
                .chain(&NOTES)
                .copied()
                .collect();
            look(&screen).0
        };
        assert_eq!(with(&["› ~Ask Codex to do anything~"]), Look::EmptyLine);
        assert_eq!(with(&["› "]), Look::EmptyLine);
        assert_eq!(with(&["› short"]), Look::Words("short".into()));
        assert_eq!(
            with(&["› one", "  two", "", "  three"]),
            Look::Words("one  two  three".into())
        );
        for list in [
            &[
                "  Hooks need review",
                "› 1. Review hooks",
                "  2. Trust all and continue",
                "  3. Continue without trusting (hooks",
                "     won't run)",
                "",
                "  enter confirm · esc skip",
            ][..],
            &[
                "› [x]  1  Unnamed hook",
                "",
                "  space/enter toggle · esc back",
            ],
        ] {
            assert!(look(list).0 == Look::Menu, "{list:?}");
        }
        for other in [
            &["$ codex"][..],
            &["› Look at the lamps", "", "• There are three."],
            &[],
        ] {
            assert!(look(other).0 == Look::NotFound, "{other:?}");
        }
    }

    #[test]
    fn what_opens_below_the_line_is_counted() {
        let listed = look(&["› /mo", "", "  /model  choose a model", "  /move  go"]).1;
        assert_eq!(listed, 2);
    }

    #[test]
    fn only_a_mark_of_its_very_length_stands_for_a_long_message() {
        let long = "가".repeat(PASTED_LETTERS + 1);
        assert!(is_a_mark_for("[PastedContent1001chars]", &long));
        assert!(!is_a_mark_for("[PastedContent1002chars]", &long));
        assert!(!is_a_mark_for("[PastedContent5chars]", "short"));
    }
}
