//! The one place that reads what Claude Code drew, to say whether its input line is there and what stands
//! in it. What it does not know for certain it calls not found.
//!
//! It knows one drawing: between two rules a line that begins with `❯`, and under it lines that are
//! indented. That is held against no recording of Claude Code yet, only against drawings made up here.

use vt100::{Cell, Screen};

use crate::sending::squeezed;

const PROMPT: &str = "❯";
const RULE: &str = "────────";
/// From these on, as its manual says, Claude Code draws a mark in the place of what is pasted.
const PASTED_LETTERS: usize = 800;
const PASTED_LINES: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Look {
    /// Its placeholder may be drawn there.
    EmptyLine,
    /// What stands there, without any space.
    Words(String),
    Menu,
    NotFound,
}

/// Whether `words` are all of `message` and nothing else.
pub(crate) fn reads_as(words: &str, message: &str) -> bool {
    let is_long = message.chars().nth(PASTED_LETTERS).is_some()
        || message.lines().nth(PASTED_LINES).is_some();
    words == squeezed(message) || (is_long && is_paste_mark(words))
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

struct Row<'a>(Vec<&'a Cell>);

impl Row<'_> {
    fn text(&self) -> String {
        let letters = self.0.iter().map(|cell| match cell.contents() {
            "" if cell.is_wide_continuation() => "",
            "" => " ",
            letter => letter,
        });
        letters.collect()
    }

    /// Whether nothing the person typed is here: all of it is dim, and the cursor may stand on its first
    /// letter.
    fn is_a_placeholder(&self) -> bool {
        let mut drawn = self
            .0
            .iter()
            .filter(|cell| !cell.contents().trim().is_empty());
        let mut rest = drawn.clone().skip(1);
        let begins = drawn
            .next()
            .is_none_or(|first| first.dim() || (first.inverse() && rest.clone().next().is_some()));
        begins && rest.all(|cell| cell.dim())
    }
}

/// What `screen` shows, from its lowest two rules.
pub(super) fn look(screen: &Screen) -> Look {
    read_rows(screen).0
}

/// How many rows below the input line look like a list to choose from, as of files after a `@`.
pub(super) fn rows_of_a_list(screen: &Screen) -> usize {
    read_rows(screen).1
}

fn read_rows(screen: &Screen) -> (Look, usize) {
    let (rows, cols) = screen.size();
    let rows: Vec<Row<'_>> = (0..rows.get())
        .map(|row| {
            Row((0..cols.get())
                .filter_map(|col| screen.cell(row, col))
                .collect())
        })
        .collect();
    let texts: Vec<String> = rows.iter().map(Row::text).collect();
    let mut rules = texts.iter().enumerate().rev();
    let mut next_rule = || {
        rules
            .find(|(_, text)| text.starts_with(RULE))
            .map(|(row, _)| row)
    };
    // The lowest two rules alone: an input line higher up is what is left of an earlier drawing.
    let (end, start) = (next_rule(), next_rule());
    let below = end.and_then(|end| texts.get(end + 1..)).unwrap_or_default();
    let line = start.zip(end).and_then(|(start, end)| {
        let inside = start + 1..end;
        input_line(texts.get(inside.clone())?, rows.get(inside)?)
    });
    let listed = below.iter().filter(|text| is_of_a_list(text)).count();
    let above = start.and_then(|start| texts.get(..start));
    let look = match line {
        Some(line) => {
            let is_a_menu = below.iter().any(|text| text.contains(PROMPT))
                || above
                    .unwrap_or_default()
                    .iter()
                    .any(|text| is_a_choice(text));
            if is_a_menu { Look::Menu } else { line }
        }
        None if texts.iter().any(|text| text.contains(PROMPT)) => Look::Menu,
        None => Look::NotFound,
    };
    (look, listed)
}

/// `None` for rows that are no input line.
fn input_line(inside: &[String], cells: &[Row<'_>]) -> Option<Look> {
    let (first, more) = inside.split_first()?;
    let words = first.strip_prefix(PROMPT)?;
    let is_indented = |text: &String| text.starts_with("  ") || text.trim().is_empty();
    if !words.starts_with(char::is_whitespace) || !more.iter().all(is_indented) {
        return None;
    }
    let (first_cells, more_cells) = cells.split_first()?;
    let typed = Row(first_cells.0.iter().skip(1).copied().collect());
    let is_empty = typed.is_a_placeholder()
        && more_cells
            .iter()
            .flat_map(|row| &row.0)
            .all(|cell| cell.dim() || cell.contents().trim().is_empty());
    if is_empty {
        return Some(Look::EmptyLine);
    }
    let words = more
        .iter()
        .fold(words.to_owned(), |words, line| words + line);
    Some(Look::Words(squeezed(&words)))
}

/// Whether a row above the input line is one of a menu. What the person said before begins with the same
/// sign, in the first column and without a number.
fn is_a_choice(text: &str) -> bool {
    let Some((before, choice)) = text.split_once(PROMPT) else {
        return false;
    };
    let number = choice.trim_start().split_once('.');
    let is_numbered = number.is_some_and(|(number, _)| {
        !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit())
    });
    !before.is_empty() || is_numbered
}

fn is_of_a_list(text: &str) -> bool {
    let text = text.trim_start();
    let mark = text.split(' ').next().unwrap_or_default();
    matches!(mark, "+" | "*" | "◇" | "•" | "-") || text.starts_with('/')
}

#[cfg(test)]
#[path = "drawn_line_tests.rs"]
mod tests;
