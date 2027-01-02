//! The terminals Atlas runs for the person. Each holds one program in a pseudo-terminal: their own
//! login shell, or a shell with one fixed line that starts an agent. Beside them it asks such a
//! tool who is signed in ([`SignIns`]).
//!
//! It names no agent program: whoever opens one hands it in as a `TalkProgram` of `agent-talk`. An agent it
//! starts can report its conversation ([`Opening::talk`]), and the person then answers
//! what it asks from Atlas or on the terminal ([`Terminals::answer`]).
//!
//! Nothing a program draws or a person types is logged or written to a file: a terminal's last
//! output is held in memory only, and read as terminal control sequences and, to send
//! a message or a stop, for where the input line is and what stands in it (`talk::drawn_line`): the
//! thirteenth exception of the workshop's surfaces.
//!
//! On macOS and Linux a shell of the person's starts the agent; on Windows Atlas does, as no line is read alike by
//! the shells there (`windows::launch`). All else, what is told of the agent and when it may be typed to, is one.

#![deny(unsafe_code)]

#[cfg(unix)]
#[expect(
    unsafe_code,
    reason = "no safe crate linked here reads the account's record"
)]
mod account;
#[cfg(unix)]
mod agent_line;
#[cfg(unix)]
mod agent_marks;
#[cfg(unix)]
mod beside_shell;
#[cfg(unix)]
mod carrier;
mod control_sequences;
#[cfg(unix)]
mod end_rule;
#[cfg(unix)]
mod environment;
mod flow;
mod hand_over;
mod history;
mod judging;
#[cfg(unix)]
mod launch;
mod opening;
mod own_folder;
#[cfg(unix)]
mod own_shell;
mod pictures;
#[cfg(unix)]
mod plain_line;
mod program_status;
#[cfg(unix)]
#[expect(
    unsafe_code,
    reason = "a started program is made ready between fork and exec, which has no safe form"
)]
mod pseudo_terminal;
#[cfg(unix)]
mod ruled_line;
mod ruled_run;
mod sending;
mod sign_in;
mod talk;
mod terminals;
#[cfg(windows)]
mod windows;
mod work_folder;

#[cfg(windows)]
use windows::{account, agent_marks, beside_shell, carrier, launch, pseudo_terminal};

pub use agent_talk::program::{Attaches, Effort, Mode, ModelName, Settings, SignIn, Tools};
pub use judging::{
    AnswerKey, CallEnd, CallLetGo, CallToJudge, FileToWrite, Goes, Judged, JudgesCalls, KeepsTurns,
    Leaves, LeftText, MayWrite, OfATurn, Parted, Stands, StoodUntilThen,
};
pub use opening::{
    AccountFolder, Agent, Arrived, HearsTalk, Kind, LONGEST_FIRST_MESSAGE, Limit, Listed,
    MOST_TERMINALS, Opening, OtherRules, Page, PlainStart, Program, Refusal, Size, State,
    StatusLine, TalkStart, Tell, Usage,
};
#[cfg(unix)]
pub use own_shell::in_own_shell;
pub use pictures::{KeptPicture, LARGEST_PICTURE};
pub use program_status::{BlockedBy, OnTold, ProgramState, ToldByAgent};
pub use ruled_run::{RuledRun, RuledStart, RulesFor, Servers};
pub use sending::{EnteredBy, HeldFrom, LONGEST_MESSAGE, NoMessage, NotTyped, OwnMessage, Sent};
pub use sign_in::{Answered, By, Question, SignIns};
pub use talk::{EarlierTalk, FileState};
pub use terminals::{AgentInTerminal, StartsOnHold, Terminals};
