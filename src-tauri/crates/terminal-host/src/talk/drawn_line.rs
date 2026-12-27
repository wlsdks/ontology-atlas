//! What the program finds of its input line on the drawn screen, and whether a message stands there.

use agent_talk::FirstQuestion;
use agent_talk::program::{DrawnCell, DrawnRow, InputLine, Look, TalkProgram};
use vt100::Screen;

use crate::sending::squeezed;

/// Whether `words`, without their spaces, are all of `message` and nothing else.
pub(crate) fn reads_as(program: &dyn TalkProgram, words: &str, message: &str) -> bool {
    words == squeezed(message) || program.is_a_mark_for(words, message)
}

fn rows_of(screen: &Screen) -> Vec<DrawnRow<'_>> {
    let (rows, cols) = screen.size();
    let rows = (0..rows.get()).map(|row| {
        let cells = (0..cols.get()).filter_map(|col| screen.cell(row, col));
        let cells = cells.map(|cell| DrawnCell {
            letter: cell.contents(),
            ends_a_wide_letter: cell.is_wide_continuation(),
            is_dim: cell.dim(),
            is_inverse: cell.inverse(),
        });
        DrawnRow(cells.collect())
    });
    rows.collect()
}

pub(super) fn first_question(program: &dyn TalkProgram, screen: &Screen) -> FirstQuestion {
    program.first_question(&rows_of(screen))
}

pub(super) fn input_line(program: &dyn TalkProgram, screen: &Screen) -> InputLine {
    let mut line = program.input_line(&rows_of(screen));
    if let Look::Words(words) = &mut line.look {
        *words = squeezed(words);
    }
    line
}

#[cfg(test)]
#[path = "drawn_line_tests.rs"]
mod tests;
