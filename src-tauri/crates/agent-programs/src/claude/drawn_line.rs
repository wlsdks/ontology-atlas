//! Reads what Claude Code drew, to say whether its input line is there and what stands in it. What it does not know for certain it calls not found.
//!
//! It knows one drawing: between two rules a line that begins with `❯`, and under it lines that are
//! indented. Where they are more than there is room for, one of the rules says how many it hides, and the
//! first line may be one of those. That was held against recordings of Claude Code 2.1.358.

use agent_talk::FirstQuestion;
use agent_talk::program::{DrawnCell, DrawnRow, Escape, InputLine, Look, in_one_line};

const PROMPT: &str = "❯";
const RULE: &str = "────────";
/// From these on, as its manual says, Claude Code draws a mark in the place of what is pasted.
const PASTED_LETTERS: usize = 800;
const PASTED_LINES: usize = 3;

/// Whether `words` are the mark that Claude Code draws in the place of `message`.
pub(super) fn is_a_mark_for(words: &str, message: &str) -> bool {
    let is_long = message.chars().nth(PASTED_LETTERS).is_some()
        || message.lines().nth(PASTED_LINES).is_some();
    is_long && is_paste_mark(words)
}

/// `[Pasted text #1 +120 lines]` without its spaces.
fn is_paste_mark(words: &str) -> bool {
    let inside = words
        .strip_prefix("[Pastedtext#")
        .and_then(|rest| rest.strip_suffix(']'));
    let is_number = |text: &str| !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit());
    inside.is_some_and(|inside| match inside.split_once('+') {
        None => is_number(inside),
        Some((number, lines)) => {
            let lines = lines
                .strip_suffix("lines")
                .or_else(|| lines.strip_suffix("line"));
            is_number(number) && lines.is_some_and(is_number)
        }
    })
}

/// Those of its versions so far.
const ASKS_FOR_TRUST: [&str; 3] = [
    "trust this folder",
    // In a Git repository, since 2.1.358 at the latest.
    "trust this repository",
    "trust the files in this folder",
];

pub(super) fn first_question(rows: &[DrawnRow<'_>]) -> FirstQuestion {
    let drawn = in_one_line(rows);
    if ASKS_FOR_TRUST.iter().any(|words| drawn.contains(words)) {
        FirstQuestion::TrustsTheFolder
    } else {
        FirstQuestion::Another
    }
}

/// Whether nothing the person typed is here: all of it is dim, and the cursor may stand on its first
/// letter.
fn is_a_placeholder(typed: &[DrawnCell<'_>]) -> bool {
    let mut drawn = typed.iter().filter(|cell| !cell.letter.trim().is_empty());
    let mut rest = drawn.clone().skip(1);
    let begins = drawn
        .next()
        .is_none_or(|first| first.is_dim || (first.is_inverse && rest.clone().next().is_some()));
    begins && rest.all(|cell| cell.is_dim)
}

/// The input line has half of the terminal's rows, as measured with Claude Code 2.1.358.
const ROWS_FOR_A_HIDDEN_ONE: u16 = 2;

/// How many rows of the input line the rule `text` hides behind it, as `─── ↑ 4 more ───` does. `None` for
/// what is no rule.
fn hidden_behind(text: &str) -> Option<u16> {
    let label = || {
        let inside = text.trim_end().strip_prefix('─')?.strip_suffix('─')?;
        let label = inside.trim_matches('─').strip_prefix(' ')?;
        let rows = label.strip_prefix(['↑', '↓'])?.strip_suffix(" more ")?;
        rows.trim_start().parse().ok()
    };
    label().or_else(|| text.starts_with(RULE).then_some(0))
}

/// What `rows` show, from their lowest two rules.
pub(super) fn input_line(rows: &[DrawnRow<'_>]) -> InputLine {
    let texts: Vec<String> = rows.iter().map(DrawnRow::text).collect();
    let mut rules = texts.iter().enumerate().rev();
    let mut next_rule = || rules.find_map(|(row, text)| Some((row, hidden_behind(text)?)));
    // The lowest two rules alone: an input line higher up is what is left of an earlier drawing.
    let (end, start) = (next_rule(), next_rule());
    let below = end.and_then(|(end, _)| texts.get(end + 1..));
    let below = below.unwrap_or_default();
    let line = start.zip(end).and_then(|((start, above), (end, under))| {
        let inside = texts.get(start + 1..end)?;
        let hidden = above.saturating_add(under);
        let part = Look::PartOfWords {
            lacks_rows: hidden.saturating_mul(ROWS_FOR_A_HIDDEN_ONE),
        };
        if above > 0 {
            return inside.iter().all(|text| is_indented(text)).then_some(part);
        }
        let line = between_the_rules(inside, rows.get(start + 1..end)?)?;
        Some(if under > 0 { part } else { line })
    });
    let look = match line {
        // What stands above the line was said before, by whoever, and may have any sign in it.
        Some(_) if below.iter().any(|text| is_a_choice(text)) => Look::Menu,
        Some(line) => line,
        None if texts.iter().any(|text| text.contains(PROMPT)) => Look::Menu,
        None => Look::NotFound,
    };
    let listed = below.iter().filter(|text| is_of_a_list(text)).count();
    InputLine {
        look,
        escape: Escape::StopsTheTurn,
        listed,
    }
}

fn is_indented(text: &str) -> bool {
    text.starts_with("  ") || text.trim().is_empty()
}

/// `None` for rows that are no input line.
fn between_the_rules(inside: &[String], cells: &[DrawnRow<'_>]) -> Option<Look> {
    let (first, more) = inside.split_first()?;
    let words = first.strip_prefix(PROMPT)?;
    if !words.starts_with(char::is_whitespace) || !more.iter().all(|text| is_indented(text)) {
        return None;
    }
    let (first_cells, more_cells) = cells.split_first()?;
    let typed = first_cells.0.get(1..).unwrap_or_default();
    let is_empty = is_a_placeholder(typed)
        && more_cells
            .iter()
            .flat_map(|row| &row.0)
            .all(|cell| cell.is_dim || cell.letter.trim().is_empty());
    if is_empty {
        return Some(Look::EmptyLine);
    }
    let words = more
        .iter()
        .fold(words.to_owned(), |words, line| words + line);
    Some(Look::Words(words))
}

/// Whether a row below the input line is one of a menu. A status line may have the sign further on.
fn is_a_choice(text: &str) -> bool {
    let is_of_a_frame = |letter: char| letter.is_whitespace() || ('─'..='╿').contains(&letter);
    text.trim_start_matches(is_of_a_frame).starts_with(PROMPT)
}

fn is_of_a_list(text: &str) -> bool {
    let text = text.trim_start();
    let mark = text.split(' ').next().unwrap_or_default();
    matches!(mark, "+" | "*" | "◇" | "•" | "-") || text.starts_with('/')
}
