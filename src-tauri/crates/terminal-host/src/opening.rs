use std::fmt;
use std::io;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Instant, SystemTime};

use agent_talk::Heard;
use agent_talk::program::{AgentProgram, ModelName, PlainAgent, TalkProgram};
use uuid::Uuid;

use crate::judging::JudgesCalls;
use crate::program_status::ToldByAgent;
use crate::ruled_run::RuledRun;

/// In bytes: the message is one argument of the agent. macOS starts no program with more than 1 MiB of
/// arguments and environment together, the person's own exports among them. Linux takes 128 KiB for any
/// one of them, the name of the variable the message waits in and an ending zero included. Windows takes 32,767
/// letters for all arguments together, where each quote of the message counts twice.
pub const LONGEST_FIRST_MESSAGE: usize = if cfg!(target_os = "macos") {
    512 * 1024
} else if cfg!(windows) {
    24 * 1024
} else {
    128 * 1024 - "ATLAS_FIRST=\0".len()
};

/// How many terminals may run at once, shells in which nobody entered a line aside. Full ones take about 17 MB each
/// in the page and 1.5 MB here; the agent in one takes 600 MB and more.
pub const MOST_TERMINALS: usize = 48;
/// How many may run at once with those shells.
pub(crate) const MOST_WITH_UNTOUCHED: usize = MOST_TERMINALS + 12;

/// What to start, all of it named by a Rust caller: the page names a terminal by its id only.
#[derive(Clone)]
pub struct Opening {
    pub folder: PathBuf,
    pub size: Size,
    pub program: Program,
    /// None for the terminal's own, for which nothing is set.
    pub account: Option<AccountFolder>,
    /// What the agent is handed to say how much of the plan is used. None hands nothing over.
    pub status_line: Option<StatusLine>,
    /// Is told what the agent reports of the conversation. None leaves it to the terminal alone.
    pub talk: Option<Arc<dyn HearsTalk>>,
    /// For [`Program::Talk`]. None leaves it to the person's own settings.
    pub model: Option<ModelName>,
    /// For [`Program::Talk`]. None has it read the folder's.
    pub other_rules: Option<OtherRules>,
    /// For [`Program::Talk`]. Hears each call before it goes. None leaves every call to the program, unheard.
    pub judge: Option<Arc<dyn JudgesCalls>>,
}

/// Rules that an agent reads in place of the folder's own. Where it is not certain that it reads these alone, it
/// is not started.
#[derive(Clone)]
pub struct OtherRules {
    /// The folder's own files, as patterns of whole paths.
    pub leaves_out: Vec<String>,
    /// All of `laid`, in the same way: it goes when the agent left, and with it whatever was written there.
    pub unwritten: Vec<String>,
    /// Is held for as long as the agent may read them, and let go when it left.
    pub laid: Arc<dyn Send + Sync>,
}

/// An account of the list. In a shell it holds for every such program that the person starts there.
#[derive(Clone)]
pub struct AccountFolder {
    pub of: &'static dyn AgentProgram,
    /// Letter for letter: spelled another way it is another sign-in.
    pub folder: PathBuf,
}

/// Holds the conversations of terminals by their ids, each as long as its terminal is held.
pub trait HearsTalk: Send + Sync {
    /// Before anything is said in it.
    fn opened(&self, terminal: &str);

    /// Is called on the one thread that hears every terminal, and answers when it wants to be called again
    /// where nothing is said before. The first call comes at once. What was on its way may still come after `forgotten`.
    fn hear(&self, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant>;

    /// The terminal and all that it drew are held no more.
    fn forgotten(&self, terminal: &str);
}

/// What became of an answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Arrived {
    /// the agent has it, and takes the first answer of the two places.
    Sent,
    /// The question waits here no more, its hook took no answer, or a yes came after every call was refused.
    NotTaken,
}

/// The status line the agent would draw in the opening's folder, on its account, without Atlas.
#[derive(Clone)]
pub struct StatusLine {
    /// Its command. None where the person has no line.
    pub own: Option<String>,
    pub tell: Tell,
}

/// Never the command, which is the person's.
impl fmt::Debug for StatusLine {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("StatusLine")
    }
}

/// Is told on [`Terminals::hear_usage`](crate::Terminals::hear_usage) and once as the terminal ends.
pub type Tell = Arc<dyn Fn(Usage) + Send + Sync>;

/// What the status line of one agent was told last. A program in the terminal could forge it, so
/// it is for reading only.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Usage {
    NoAnswer,
    /// An answer came and no figure with it: another plan, or a key.
    NotGiven,
    Figures {
        five_hour: Option<Limit>,
        weekly: Option<Limit>,
        /// When the figures were new, or an answer came after which they were the same.
        read_at: SystemTime,
    },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Limit {
    pub percent: f64,
    pub resets_at: SystemTime,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    pub cols: u16,
    pub rows: u16,
}

#[derive(Clone)]
pub enum Program {
    Shell,
    Talk(&'static dyn TalkProgram, TalkStart),
    Ruled(Box<RuledRun>),
    Plain(&'static PlainAgent, PlainStart),
}

/// What an agent that Atlas only starts is to begin with.
#[derive(Clone)]
pub struct PlainStart {
    /// By which it is found again, where the program takes a name.
    pub session: Uuid,
    pub goes_on: bool,
    /// An empty one opens the program and sends nothing.
    pub message: String,
}

#[derive(Clone)]
pub enum TalkStart {
    /// A new conversation under `session`. An empty `message` opens the program and sends nothing.
    First { session: Uuid, message: String },
    /// The conversation `session`. Where the program refuses it, because it never began, as after a
    /// No to "Trust this folder?", it begins now with `message`. A caller that knows it began passes
    /// an empty one: the program refuses a conversation whose record was deleted as well, and an old
    /// request would run again.
    Continue { session: Uuid, message: String },
    /// The conversation `session` with `message` as its next one. Where the program refuses the
    /// conversation nothing begins: the message would stand there without what was said before it.
    GoOnWith { session: Uuid, message: String },
    /// The conversation `session`, whose id the program neither went on with nor began anew. Where it
    /// refuses it once more, the conversation `spare`, which begins if it never did. There is no
    /// message: a refusal does not prove that `session` never got it. `session` comes first each
    /// time, so a conversation that was only out of reach is found again.
    ContinueOrSpare { session: Uuid, spare: Uuid },
}

impl TalkStart {
    /// What the program is given to answer, if it comes to that.
    pub(crate) fn message(&self) -> Option<&str> {
        match self {
            Self::First { message, .. }
            | Self::Continue { message, .. }
            | Self::GoOnWith { message, .. } => Some(message.as_str()),
            Self::ContinueOrSpare { .. } => None,
        }
        .filter(|message| !message.is_empty())
    }
}

impl Program {
    /// `None` for a plain shell.
    pub(crate) fn agent_command(&self) -> Option<&'static str> {
        match self {
            Self::Shell => None,
            Self::Talk(program, _) => Some(program.command()),
            Self::Ruled(run) => Some(run.program.command()),
            Self::Plain(agent, _) => Some(agent.command),
        }
    }
}

/// Never the message, which is the person's own words.
impl fmt::Debug for Program {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Shell => "Shell",
            Self::Talk(_, TalkStart::First { .. }) => "Talk(First)",
            Self::Talk(_, TalkStart::Continue { .. }) => "Talk(Continue)",
            Self::Talk(_, TalkStart::GoOnWith { .. }) => "Talk(GoOnWith)",
            Self::Talk(_, TalkStart::ContinueOrSpare { .. }) => "Talk(ContinueOrSpare)",
            Self::Ruled(run) => return run.fmt(f),
            Self::Plain(..) => "Plain",
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Shell,
    Agent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    Running,
    Ended,
}

/// How the agent that Atlas's line started stands, not one the person starts later in the same
/// shell. After [`State::Ended`] it keeps its last value. A hostile program in the terminal could
/// forge it: it may change words, refuse a press or choose what the person's next Continue passes,
/// and never start or end anything by itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Agent {
    /// The line has not begun: the person's startup files run, or they kept it from running for
    /// good. No agent was started and no message was passed.
    Starting,
    /// It may still be asking whether to trust the folder, before any conversation.
    /// Also told of a terminal that was closed in a flood of output, which may have hidden the start.
    Running,
    /// The person pressed Ctrl+Z and is in a shell beside it.
    Paused,
    /// The person is in their shell. The status is 127 only where that shell knows no such program, so
    /// none was started. Any other proves nothing of a conversation: a program may leave with 1 after
    /// a No to "Trust this folder?" and at a broken settings file alike.
    Left(u8),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Listed {
    pub id: String,
    pub kind: Kind,
    pub state: State,
    /// None for a plain shell.
    pub agent: Option<Agent>,
    /// The agent refused to go on with the conversation, and Atlas's line went on to
    /// begin it anew, which the agent refuses where it exists. It stays so. It does not prove that
    /// the new conversation, or the spare, exists: a No to "Trust this folder?" ends it before that.
    /// It can be forged as [`Agent`] can: it may change words or give the next Continue a spare id,
    /// and never send anything.
    pub began_anew: bool,
    /// The line went over to the spare of [`TalkStart::ContinueOrSpare`]. It stays so and can be
    /// forged alike.
    pub is_spare: bool,
    /// What the person's shell opens for the agent's name may not take [`Opening::other_rules`], so no agent was
    /// started. It can be forged alike.
    pub takes_no_other_rules: bool,
    /// Of a [`Program::Plain`] alone.
    pub told: Option<ToldByAgent>,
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
    /// The agent's word names this file, which Atlas can start nothing from without a shell that would read
    /// the person's message.
    UnknownProgramFile(PathBuf),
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
            Self::UnknownProgramFile(file) => {
                return write!(f, "nothing is started from {}", file.display());
            }
            Self::NotStarted(error) => return write!(f, "the program did not start: {error}"),
        })
    }
}

impl std::error::Error for Refusal {}
