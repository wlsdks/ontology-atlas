use std::fmt;
use std::io;
use std::path::PathBuf;
use std::sync::Arc;

use uuid::Uuid;

/// How many terminals may run at once.
pub const MOST_TERMINALS: usize = 12;

/// What to start, all of it named by a Rust caller: the page names a terminal by its id only.
#[derive(Debug, Clone)]
pub struct Opening {
    pub folder: PathBuf,
    pub size: Size,
    pub program: Program,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    pub cols: u16,
    pub rows: u16,
}

#[derive(Clone)]
pub enum Program {
    Shell,
    Claude(ClaudeStart),
}

#[derive(Clone)]
pub enum ClaudeStart {
    /// A new conversation under `session`. An empty `message` opens Claude Code and sends nothing.
    First { session: Uuid, message: String },
    /// The conversation `session`. Where Claude Code never began it, as after a No to "Trust this
    /// folder?", it begins now with `message`.
    Continue { session: Uuid, message: String },
}

/// Never the message, which is the person's own words.
impl fmt::Debug for Program {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Shell => "Shell",
            Self::Claude(ClaudeStart::First { .. }) => "Claude(First)",
            Self::Claude(ClaudeStart::Continue { .. }) => "Claude(Continue)",
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Shell,
    Claude,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    Running,
    Ended,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Listed {
    pub id: String,
    pub kind: Kind,
    pub state: State,
}

/// Where a terminal's output goes: bytes to draw, then once an empty message for its end. `false`
/// says that nobody is there any more.
pub type Page = Arc<dyn Fn(Vec<u8>) -> bool + Send + Sync>;

#[derive(Debug)]
pub enum Refusal {
    NotSupportedHere,
    /// [`MOST_TERMINALS`] run already.
    TooMany,
    /// The folder is not there, or is no folder.
    NoFolder,
    /// The first message is longer than a program can be started with, or holds a NUL.
    MessageNotCarried,
    /// No terminal has this id.
    Unknown,
    /// Its program has ended, so nothing reads what is typed.
    Ended,
    /// The program reads nothing and more is typed than is kept for it.
    InputFull,
    /// The system did not start it.
    NotStarted(io::Error),
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::NotSupportedHere => "terminals are not supported on this system",
            Self::TooMany => "as many terminals run as may run at once",
            Self::NoFolder => "the folder is not there",
            Self::MessageNotCarried => "the first message is too long, or holds a NUL",
            Self::Unknown => "there is no such terminal",
            Self::Ended => "the terminal's program has ended",
            Self::InputFull => "the program does not read what is typed",
            Self::NotStarted(error) => return write!(f, "the program did not start: {error}"),
        })
    }
}

impl std::error::Error for Refusal {}
