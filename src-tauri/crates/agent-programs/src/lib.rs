//! What each agent program does its own way: one file a program, and [`PROGRAMS`] lists them. Whoever
//! needs to know asks its [`Program`] and names none. It describes a program and never runs one.
//!
//! What a program is in a terminal it answers itself, as an `AgentProgram` and, once its conversation is heard
//! there, as a `TalkProgram` of `agent-talk`: that is all `terminal-host` knows of it.

#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod calls;
mod claude;
pub mod claude_calls;
pub mod claude_run;
mod codex;
pub mod command_changes;
#[cfg(any(test, feature = "test-hooks"))]
mod made_up;
mod on_a_line;
mod plain_agents;
pub mod plan_use;
mod shell_commands;
mod shell_word;
mod tool;

pub use calls::{CallsOfClaudeCode, FileLeft, FilesOfACall, Over, ReadsCalls, TextOf};
pub use claude::{ClaudeCode, TOOLS_OF_THE_HAND};
pub use codex::{
    ASKED_BY as CODEX_ASKED_BY, CallsOfCodex, Codex, address_may_be_seen, command_may_be_seen,
    offered as codex_models, plan_use as codex_plan_use,
};
#[cfg(any(test, feature = "test-hooks"))]
pub use made_up::MadeUp;
pub use plain_agents::{PLAIN_AGENTS, plain_agent};
pub use tool::Tool;

/// An agent program Atlas knows.
#[derive(Debug, Clone, Copy)]
pub struct Program {
    /// `claude-acp` or `codex-acp`: the names of the protocol that Atlas left. Folders, kept talks and
    /// `acp-work.jsonl` on people's disks hold them, so they stay.
    pub id: &'static str,
    /// As a person knows it.
    pub name: &'static str,
    /// As the contract of Work status names it.
    pub tool: &'static str,
    pub mark: Mark,
    /// Who runs the model behind it, and so receives what it reads.
    pub provider: &'static str,
    /// What starts it in a terminal.
    pub command: &'static str,
    /// Its own, where its name alone does not lead to its sign-in.
    pub sign_in_command: Option<&'static str>,
    /// Whether the settings Atlas writes for it make it ask before every call of a tool, a tool server's
    /// too, so Atlas's own server need not ask as well.
    pub settings_make_it_ask: bool,
    /// The settings file from which it reads tool servers by itself, where handing it the same server
    /// again would run that twice.
    pub reads_servers_from: Option<&'static str>,
    /// The mode in which it asks before each write, as it names it.
    pub asking_mode: &'static str,
    pub opens_in: OpensIn,
    pub mode_news: ModeNews,
    pub running_turn: RunningTurn,
    /// Whether one task can be opened on an account, a model and rules other than its usual ones.
    pub task_picks_account: bool,
    /// Whether a person is asked to trust the hooks by which it tells Atlas anything.
    pub asks_to_trust_hooks: bool,
}

/// What stands beside its name on the Work screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mark {
    ItsMakers,
    /// One that is nobody's, where its maker lets others write the name alone.
    Plain,
}

/// The mode Atlas sets as a conversation opens.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpensIn {
    /// The one the person used last.
    LastSeen,
    /// [`Program::asking_mode`], for a program no setting makes ask.
    AskingMode,
}

/// How the program tells that its mode changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModeNews {
    BeforeTheAnswer,
    /// It may say nothing.
    MaybeNone,
}

/// What a change to its asking mode does to the turn that runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunningTurn {
    AsksFromNowOn,
    /// It takes the change, says so, and goes on writing unasked until the turn ends.
    GoesOnUnasked,
}

/// A chat opens for each of these and for no other. Joining requires a run of the installed app that shows
/// a refusal that writes nothing, a yes that writes, and a new question after one yes, for every way it writes.
pub static PROGRAMS: [Program; 2] = [claude::PROGRAM, codex::PROGRAM];

/// `None` for a program Atlas has no recording of.
pub fn program_of(id: &str) -> Option<&'static Program> {
    PROGRAMS.iter().find(|program| program.id == id)
}

/// A stand-in for Claude Code with an input line, whose drawing is made up. Perl runs it.
#[cfg(any(test, feature = "test-hooks"))]
pub const CLAUDE_WITH_A_LINE: &str = include_str!("claude/claude_with_a_line.pl");

/// A stand-in for Codex that is made up from its source (`rust-v0.180.0`), run by Perl as well.
///
/// Its conversations are named by itself. `trusted` in the home holds what the person said yes to, and
/// `answers` what they pick where it asks. Of `reports` one that `keeps` a line goes to its file of the
/// conversation, and one that `waits_for` a file waits; the others are given to their hook. TOML on one
/// line is JSON with another sign before each value. Where the home has `draws` it goes on with an input line: a word
/// written into `does` has it do something, and `did` tells what a key did.
#[cfg(any(test, feature = "test-hooks"))]
pub const CODEX_WITH_HOOKS: &str = include_str!("codex/codex_with_hooks.pl");

/// A stand-in for one of [`PLAIN_AGENTS`], run by Perl: it tells what it was given, asks whether the terminal knows
/// OSC 7501, and then says of itself each line with a `=` that is typed. `quit <status>` ends it.
#[cfg(any(test, feature = "test-hooks"))]
pub const PLAIN_WITH_STATUS: &str = include_str!("plain_with_status.pl");
