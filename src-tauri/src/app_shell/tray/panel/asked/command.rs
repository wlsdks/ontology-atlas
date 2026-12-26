//! A command set in rows that show the whole of it: which words stand on which row, and where one was
//! broken. The widths are those the words are drawn with.

use unicode_segmentation::UnicodeSegmentation as _;

/// More than this stands behind Open.
pub(crate) const MOST_ROWS: usize = 12;
/// More bytes than so many rows can hold, whatever the widths: nothing is measured.
const LONGEST: usize = 8 * 1024;
const TAB: usize = 4;
/// A row that goes on stands this much further in than its line does, and as much again where it begins
/// inside a word: one broken path never reads as two.
const FURTHER_IN: usize = 2;
const DEEPEST: usize = 8;

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Row {
    /// On the first row of each of several lines.
    pub(crate) number: Option<usize>,
    pub(crate) left: f64,
    pub(crate) words: String,
    /// The last word goes on in the next row, though no space stands there.
    pub(crate) is_broken: bool,
}

pub(crate) struct Room<'a> {
    pub(crate) width: f64,
    pub(crate) most_rows: usize,
    pub(crate) measure: &'a dyn Fn(&str) -> f64,
}

/// `None` where it takes more rows than there may be.
pub(crate) fn rows_of(command: &str, room: &Room<'_>) -> Option<Vec<Row>> {
    if command.len() > LONGEST {
        return None;
    }
    let column = (room.measure)("0");
    let command = command.strip_suffix('\n').unwrap_or(command);
    let lines = command.split('\n').count();
    if lines > room.most_rows {
        return None;
    }
    let gutter = if lines > 1 {
        columns(lines.to_string().len() + 1, column)
    } else {
        0.0
    };
    let mut rows = vec![];
    for (at, line) in command.split('\n').enumerate() {
        let mut setting = Setting {
            room,
            column,
            gutter,
            rows: &mut rows,
            number: (lines > 1).then_some(at + 1),
            left: gutter,
            words: String::new(),
            further_in: 0.0,
        };
        setting.line(line)?;
    }
    Some(rows)
}

struct Setting<'a> {
    room: &'a Room<'a>,
    column: f64,
    gutter: f64,
    rows: &'a mut Vec<Row>,
    number: Option<usize>,
    left: f64,
    words: String,
    further_in: f64,
}

impl Setting<'_> {
    fn line(&mut self, line: &str) -> Option<()> {
        let line = without_tabs(line);
        let leading = line.len() - line.trim_start_matches(' ').len();
        self.further_in = self.gutter + columns(leading.min(DEEPEST) + FURTHER_IN, self.column);
        for piece in line.split_inclusive(' ') {
            let (word, space) = piece
                .strip_suffix(' ')
                .map_or((piece, false), |word| (word, true));
            self.word(word)?;
            if space {
                // One space may hang over the edge; one more goes to the next row, so that none is lost.
                if self.words.ends_with(' ') && !self.fits(" ") {
                    self.ends_row(false)?;
                }
                self.words.push(' ');
            }
        }
        self.ends_row(false)
    }

    fn word(&mut self, word: &str) -> Option<()> {
        let mut rest = word;
        while !self.fits(rest) {
            let is_indent = self.words.trim().is_empty() && self.fits(&"0".repeat(DEEPEST));
            if !self.words.is_empty() && !is_indent {
                self.ends_row(false)?;
                continue;
            }
            let (row, next) = rest.split_at(self.breaks_at(rest));
            self.words.push_str(row);
            rest = next;
            if rest.is_empty() {
                return Some(());
            }
            self.ends_row(true)?;
        }
        self.words.push_str(rest);
        Some(())
    }

    fn fits(&self, more: &str) -> bool {
        more.is_empty() || {
            let whole = format!("{}{more}", self.words);
            self.left + (self.room.measure)(&whole) <= self.room.width
        }
    }

    /// Where a word that is longer than a row is broken: after the last of these signs that fits, or else
    /// where the row is full. Never before its first letter.
    fn breaks_at(&self, word: &str) -> usize {
        let mut full = 0;
        let mut after_sign = None;
        for (at, letter) in word.grapheme_indices(true) {
            let end = at + letter.len();
            let is_too_long = word.get(..end).is_none_or(|start| !self.fits(start));
            if is_too_long && at > 0 {
                break;
            }
            full = end;
            if matches!(letter, "/" | ":" | "=" | ",") {
                after_sign = Some(end);
            }
        }
        after_sign.unwrap_or(full)
    }

    fn ends_row(&mut self, is_broken: bool) -> Option<()> {
        if self.rows.len() == self.room.most_rows {
            return None;
        }
        self.rows.push(Row {
            number: self.number.take(),
            left: self.left,
            words: std::mem::take(&mut self.words),
            is_broken,
        });
        let inside_word = if is_broken { FURTHER_IN } else { 0 };
        self.left = self.further_in + columns(inside_word, self.column);
        Some(())
    }
}

fn without_tabs(line: &str) -> String {
    let mut written = String::with_capacity(line.len());
    let mut column = 0;
    for letter in line.graphemes(true) {
        if letter == "\t" {
            let spaces = TAB - column % TAB;
            written.extend(std::iter::repeat_n(' ', spaces));
            column += spaces;
        } else {
            written.push_str(letter);
            column += 1;
        }
    }
    written
}

#[expect(clippy::cast_precision_loss, reason = "at most a few dozen columns")]
fn columns(count: usize, column: f64) -> f64 {
    count as f64 * column
}

/// Words on at most `most` lines, the last cut at its end where more follow.
pub(crate) fn cut_into_lines(words: &str, most: usize, room: &Room<'_>) -> Vec<String> {
    let fits = |line: &str| (room.measure)(line) <= room.width;
    let mut lines: Vec<String> = vec![];
    let mut rest = words.trim();
    while !rest.is_empty() && lines.len() < most {
        if fits(rest) {
            lines.push(rest.to_owned());
            break;
        }
        let is_last = lines.len() + 1 == most;
        let mut end = 0;
        let mut after_space = None;
        for (at, letter) in rest.grapheme_indices(true) {
            let next = at + letter.len();
            let line = rest.get(..next).unwrap_or(rest);
            let holds = if is_last {
                fits(&format!("{line}…"))
            } else {
                fits(line.trim_end())
            };
            if !holds && at > 0 {
                break;
            }
            end = next;
            if letter == " " {
                after_space = Some(next);
            }
        }
        if is_last {
            lines.push(format!("{}…", rest.get(..end).unwrap_or(rest).trim_end()));
            break;
        }
        let (line, next) = rest.split_at(after_space.unwrap_or(end));
        lines.push(line.trim_end().to_owned());
        rest = next.trim_start();
    }
    lines
}

#[cfg(test)]
#[path = "command_tests.rs"]
mod tests;
