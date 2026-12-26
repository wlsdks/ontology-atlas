//! The one place that reads what Claude Code drew, to say whether its input line is there and what stands
//! in it. What it does not know for certain it calls not found.
//!
//! It knows one drawing: between two rules a line that begins with `❯`, and under it lines that are
//! indented. That is held against no recording of Claude Code yet, only against drawings made up here.

use std::num::NonZeroU16;

use vt100::{Cell, Parser, Screen};

use crate::Size;
use crate::history::History;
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

/// The screen of a terminal as it stands after all that was read of its program.
pub(crate) struct Drawn {
    parser: Parser,
    up_to: u64,
    size: Size,
}

impl Drawn {
    /// O(what is held of the output).
    pub(crate) fn of(history: &History, size: Size) -> Self {
        let cells = |cells: u16| NonZeroU16::new(cells).unwrap_or(NonZeroU16::MIN);
        let mut parser = Parser::new(cells(size.rows), cells(size.cols), 0);
        parser.process(&history.replay());
        Self {
            parser,
            up_to: history.end(),
            size,
        }
    }

    pub(crate) fn catch_up(&mut self, history: &History, size: Size) {
        if size != self.size || !history.holds_from(self.up_to) {
            *self = Self::of(history, size);
            return;
        }
        if self.up_to < history.end() {
            self.parser.process(&history.from(self.up_to, usize::MAX));
            self.up_to = history.end();
        }
    }

    /// Whether the program told the terminal to mark what is pasted, so that no letter of it is a key.
    pub(crate) fn takes_pastes(&self) -> bool {
        self.parser.screen().bracketed_paste()
    }

    pub(crate) fn look(&self) -> Look {
        look(self.parser.screen())
    }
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

fn look(screen: &Screen) -> Look {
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
    match line.filter(|_| !below.iter().any(|text| is_a_choice(text))) {
        Some(line) => line,
        None if texts.iter().any(|text| is_a_choice(text)) => Look::Menu,
        None => Look::NotFound,
    }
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

/// `❯ 1. Yes`, with whatever frame stands before it.
fn is_a_choice(text: &str) -> bool {
    let choice = text.split_once(PROMPT).map(|(_, after)| after.trim_start());
    let number = choice.and_then(|choice| choice.split_once('.'));
    number.is_some_and(|(number, _)| {
        !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit())
    })
}

#[cfg(test)]
#[path = "drawn_line_tests.rs"]
mod tests;
