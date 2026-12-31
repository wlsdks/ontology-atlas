//! What changed in one file of a started task: its lines before and now, or why no text of it is shown.
//!
//! The path is a claim. It is answered only when `task-changes`, asked anew, finds that file changed,
//! and is compared from the commit that answer names, so the rows agree with its counts.
//!
//! The text never comes from a run of Git that reads the disk. What a line was comes from Git's
//! objects, what it is from a read that no link leads to, and `git diff` tells only which lines are
//! new, gone or the same. A link swapped in while Git looks can thus change numbers and no more, and
//! rows whose two sides do not match them are thrown away.
//!
//! The caller says what is secret, by name before anything is read and by origin after. The file has
//! to be the same one once that is answered.
//!
//! Text lives as long as the answer. `Debug` of each type that holds some prints how long it is.

#![forbid(unsafe_code)]

mod answer;
mod in_a_commit;
mod patch;
mod read;
mod rows;
mod sides;
mod two_texts;

pub use answer::{
    Change, Encoding, FileRead, FileText, Line, LineEnd, LineText, Row, Shows, Withheld,
};
pub use in_a_commit::is_in_newest_commit;
pub use read::{Changed, LinesBy, Request, SecretRules, had_one_text, read};
pub use rows::{AROUND_A_CHANGE, LONGEST_LINE, MOST_ROWS};
pub use sides::MOST_BYTES;
pub use two_texts::between;
