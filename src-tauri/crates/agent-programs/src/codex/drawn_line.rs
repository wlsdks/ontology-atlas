//! Reads what Codex drew, to say whether its input line is there and what stands in it. What it does not know
//! for certain it calls not found.
//!
//! It knows the drawing that Codex's own tests hold (`rust-v0.180.0`): a line that begins with `›` at the left
//! edge, what follows of the message below it, two columns in, an empty row or a rule, and then a line or two of
//! notes. Its lists begin the chosen row with the same sign, and what it offers for a word stands above the
//! line. It was held against no Codex that ran.

use agent_talk::FirstQuestion;
use agent_talk::program::{DrawnCell, DrawnRow, Escape, InputLine, Look, in_one_line};

const PROMPT: &str = "› ";
/// Above so many letters Codex draws a mark in the place of what is pasted.
const PASTED_LETTERS: usize = 1000;

/// `[Pasted Content 1024 chars]`, with ` #2` behind it for a second one as long, and all without spaces.
pub(super) fn is_a_mark_for(words: &str, message: &str) -> bool {
    let letters = message.chars().count();
    let mark = format!("[PastedContent{letters}chars]");
    letters > PASTED_LETTERS && words == mark
}

/// Everything a row of the input line may begin with: the second at the highest effort, the last for a line that
/// goes to the shell.
const SIGNS: [&str; 3] = [PROMPT, "» ", TO_THE_SHELL];
const TO_THE_SHELL: &str = "! ";
/// Drawn above and below the line where Codex does not know the color behind it.
const RULE: &str = "────────";
const MOST_NOTES: usize = 3;
const STOPS: &str = "esc to interrupt";
/// Of a line with the keys of vi, where an Escape leaves the mode first.
const LEFT_BY_ESCAPE: [&str; 3] = ["INSERT", "REPLACE", "esc twice to interrupt"];

const ASKS_FOR_TRUST: &str = "trust the contents of this directory";
const ASKS_OF_HOOKS: &str = "Hooks need review";

pub(super) fn first_question(rows: &[DrawnRow<'_>]) -> FirstQuestion {
    let drawn = in_one_line(rows);
    if drawn.contains(ASKS_FOR_TRUST) {
        FirstQuestion::TrustsTheFolder
    } else if drawn.contains(ASKS_OF_HOOKS) {
        FirstQuestion::LetsHooksRun
    } else {
        FirstQuestion::Another
    }
}

pub(super) fn input_line(rows: &[DrawnRow<'_>]) -> InputLine {
    let texts: Vec<String> = rows.iter().map(DrawnRow::text).collect();
    // The lowest alone: Codex draws what was said before in the same way.
    let place = texts
        .iter()
        .rposition(|text| SIGNS.iter().any(|sign| text.starts_with(sign)));
    let look = place.map_or(Look::NotFound, |place| look_at(place, rows, &texts));
    let ends_a_mode = |text: &String| LEFT_BY_ESCAPE.iter().any(|mode| text.contains(mode));
    let below = place.and_then(|place| texts.get(place + 1..));
    let escape = if below.unwrap_or_default().iter().any(ends_a_mode)
        || !texts.iter().any(|text| text.contains(STOPS))
    {
        Escape::NotKnown
    } else {
        Escape::StopsTheTurn
    };
    InputLine {
        look,
        escape,
        // What it offers stands above the line, and then the look is that of a menu.
        listed: 0,
    }
}

fn look_at(place: usize, rows: &[DrawnRow<'_>], texts: &[String]) -> Look {
    let (above, from) = texts.split_at(place);
    let Some(((first, below), cells)) = from.split_first().zip(rows.get(place)) else {
        return Look::NotFound;
    };
    let (more, notes) = message_and_notes(below);
    let offers = above.iter().rev().take(2).any(|text| takes_keys(text));
    let words = first.chars().skip(1).collect::<String>();
    if offers
        || begins_with_a_number(words.trim_start())
        || notes.iter().any(|text| takes_keys(text))
    {
        return Look::Menu;
    }
    let is_drawn_so = more.iter().chain(notes).all(|text| is_indented(text));
    let drawn_notes = notes.iter().filter(|text| !is_blank(text)).count();
    // It is dim where nothing can be typed.
    let takes_words = cells.0.first().is_some_and(|sign| !sign.is_dim);
    if !is_drawn_so || !takes_words || drawn_notes > MOST_NOTES {
        return Look::NotFound;
    }
    let to_the_shell = first.starts_with(TO_THE_SHELL);
    if !to_the_shell && is_a_placeholder(cells) && more.iter().all(|text| is_blank(text)) {
        return Look::EmptyLine;
    }
    let sign = if to_the_shell { TO_THE_SHELL } else { "" };
    let more = more.iter().map(String::as_str);
    Look::Words([sign, &words].into_iter().chain(more).collect())
}

/// What of `below` is still of the message, up to a rule or to the empty row above the last group, and the rest.
fn message_and_notes(below: &[String]) -> (&[String], &[String]) {
    if let Some(rule) = below.iter().position(|text| text.starts_with(RULE)) {
        let (message, notes) = below.split_at(rule);
        return (message, notes.get(1..).unwrap_or_default());
    }
    let end = below.iter().rposition(|text| !is_blank(text));
    let drawn = end.and_then(|end| below.get(..=end)).unwrap_or_default();
    let gap = drawn.iter().rposition(|text| is_blank(text));
    gap.map_or((drawn, &[]), |gap| drawn.split_at(gap))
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
    text.contains("enter") && text.contains("esc ")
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
    fn read<T>(screen: &[&str], reads: fn(&[DrawnRow<'_>]) -> T) -> T {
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
        reads(&rows)
    }

    fn look(screen: &[&str]) -> Look {
        read(screen, input_line).look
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
            look(&screen)
        };
        assert_eq!(with(&["› ~Ask Codex to do anything~"]), Look::EmptyLine);
        assert_eq!(with(&["› "]), Look::EmptyLine);
        assert_eq!(with(&["› short"]), Look::Words(" short".into()));
        assert_eq!(
            with(&["› one", "  two", "", "  three"]),
            Look::Words(" one  two  three".into())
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
            assert!(look(list) == Look::Menu, "{list:?}");
        }
        for other in [
            &["$ codex"][..],
            &["› Look at the lamps", "", "• There are three."],
            &[],
        ] {
            assert!(look(other) == Look::NotFound, "{other:?}");
        }
    }

    #[test]
    fn its_first_questions_are_told_apart_however_narrow_they_are_drawn() {
        let asks = |screen: &[&str]| read(screen, first_question);
        let trust = [
            "  Do you trust the contents of",
            "  this directory?",
            "",
            "› 1. Yes, continue",
            "  2. No, quit",
        ];
        assert_eq!(look(&trust), Look::Menu);
        assert_eq!(asks(&trust), FirstQuestion::TrustsTheFolder);
        let hooks = ["  Hooks need", "  review", "", "› 1. Review hooks"];
        assert_eq!(asks(&hooks), FirstQuestion::LetsHooksRun);
        let sign_in = ["  Sign in", "› 1. Sign in with ChatGPT"];
        assert_eq!(asks(&sign_in), FirstQuestion::Another);
    }

    #[test]
    fn a_list_that_is_offered_above_the_line_is_a_menu() {
        for offered in [
            &[
                "› Google Calendar  [Skill]",
                "",
                "  enter insert · esc close",
                "",
                "› $goog",
            ][..],
            &[
                "  Mentions",
                "› Sample Plugin",
                "  enter/tab insert · esc close · ↑/↓ select",
                "",
                "› @sa",
            ],
        ] {
            let screen = [offered, &["", "  ~100% context left~"]].concat();
            assert!(look(&screen) == Look::Menu, "{offered:?}");
        }
    }

    #[test]
    fn every_form_of_its_line_is_known_and_one_that_takes_no_words_is_not() {
        let rule = "─".repeat(80);
        let ruled = ["", &rule, "› one", "  two", &rule, "  ~100% context left~"];
        assert_eq!(look(&ruled), Look::Words(" one  two".into()));
        let highest = ["» ~Ask Codex to do anything~", "", "  ~default~"];
        assert_eq!(look(&highest), Look::EmptyLine);
        let to_the_shell = ["! ls", "", "  ~default~", "  Shell mode"];
        assert_eq!(look(&to_the_shell), Look::Words("!  ls".into()));
        assert_eq!(look(&["! ", "", "  Shell mode"]), Look::Words("!  ".into()));
        let closed = ["~› Ask Codex to do anything~", "", "  ~default~"];
        assert_eq!(look(&closed), Look::NotFound);
        let too_many = ["› a", "", "  b", "  c", "  d", "  e"];
        assert_eq!(look(&too_many), Look::NotFound);
    }

    #[test]
    fn an_escape_stops_a_turn_only_where_codex_says_so_itself() {
        let escape = |status: &str, note: &str| {
            let screen = [status, "", "› ~Ask Codex to do anything~", "", note];
            read(&screen, input_line).escape
        };
        let working = "• Working (0s • esc to interrupt)";
        assert_eq!(escape(working, "  ~default~"), Escape::StopsTheTurn);
        assert_eq!(
            escape("• Three.", "  ~esc to interrupt~"),
            Escape::StopsTheTurn
        );
        assert_eq!(
            escape(working, "  ~INSERT · 100% context left~"),
            Escape::NotKnown
        );
        assert_eq!(escape("", "  ~esc twice to interrupt~"), Escape::NotKnown);
        assert_eq!(
            escape("• Working (0s • ctrl + x to interrupt)", ""),
            Escape::NotKnown
        );
        assert_eq!(escape("", "  ~default~"), Escape::NotKnown);
    }

    #[test]
    fn only_a_mark_of_its_very_length_stands_for_a_long_message() {
        let long = "가".repeat(PASTED_LETTERS + 1);
        assert!(is_a_mark_for("[PastedContent1001chars]", &long));
        assert!(!is_a_mark_for("[PastedContent1002chars]", &long));
        assert!(!is_a_mark_for("[PastedContent5chars]", "short"));
    }
}
