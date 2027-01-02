//! What a terminal asks of the agent program it runs. Each program answers in its own file of
//! `agent-programs`, and whoever opens a terminal hands the program in, so the terminal names none.
//!
//! A program answers here in words and runs nothing, opens no file and asks nobody.
//!
//! What only some programs can say has an answer that may be none, and the terminal then does the stricter
//! thing. A program that tells less makes fewer of the same [`Report`]s.

mod call;
mod drawn;
mod plain;
mod record;
mod report;
mod run;
mod sign_in;
mod tools;

use std::fmt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{Map, Value};

use crate::{FirstQuestion, Heard, SaidAt, SessionName, Step, Wanted};

pub use call::{Called, ON_THE_ACCOUNT, OnAccount, SETTINGS_OF_THE_LINE, on_the_path};
pub use drawn::{DrawnCell, DrawnRow, Escape, InputLine, Look, in_one_line};
pub use plain::{Conversations, MessageOption, PlainAgent, TellsItself};
pub use record::{FollowsRecord, Record};
pub use report::{By, Named, NamedSession, OfferMade, Report, Request, ToolCall, Wrote, WroteOver};
pub use run::{
    Attaches, Effort, FilesOfRun, HOOK_PROGRAM, Handed, HoldsBy, HookLine, HookWay, IsJudged, Mode,
    ModelName, RULED_FOLDER, ReportsBy, RuledCall, RuledWords, Settings, StatusLineOf, TextOfWord,
    ToHandOver, Tools, Word,
};
pub use sign_in::{AskedIn, AsksWho, OF_THE_SHELL, SignIn, SignInSaid, Tells};
pub use tools::{Answering, Decision, Places, ToolGiven};

/// How a program is called in the person's shell, and who is signed in to it.
pub trait AgentProgram: Send + Sync {
    /// As a person knows it.
    fn name(&self) -> &'static str;

    /// The word that starts it.
    fn command(&self) -> &'static str;

    /// The variable that names the folder of an account. `None` where only the terminal's own account is
    /// known, so an account that is asked for is passed over.
    fn account_variable(&self) -> Option<&'static str>;

    /// The part of a line that asks the program itself who is signed in.
    fn asks_who(&self, on: OnAccount, tells: Tells<'_>) -> AsksWho;

    /// What it answered to that.
    fn who_it_named(&self, said: &SignInSaid<'_>) -> SignIn;
}

/// The model that answered last in a conversation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LastModel {
    pub model: String,
    /// Not of the program's own maker, whose list of models says nothing of it.
    pub is_of_another_maker: bool,
}

/// One the person or a plugin added to the program, typed as `/<name>`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OwnCommand {
    pub name: String,
    /// What it is for, in its writer's words, cut short. Empty where nothing is said.
    pub what: String,
}

/// A program whose conversation is heard and answered beside its terminal.
/// A conversation as its file begins.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BegunIn {
    pub session: SessionName,
    pub folder: PathBuf,
    pub at: SaidAt,
}

pub trait TalkProgram: AgentProgram {
    /// A test of a shell that holds where what `called` starts is the program itself, and no script, alias
    /// or function that makes more of it.
    fn is_itself(&self, called: Called) -> String;

    /// What stands behind its call for a new conversation. One that names its conversations itself passes
    /// `session` over, and tells the name in its first report.
    fn begins(&self, session: &str) -> String;

    fn goes_on(&self, session: &str) -> String;

    /// Whether it names its conversations itself, so that none is known by the name it was begun with.
    fn names_its_conversations(&self) -> bool;

    /// Whether a run can be handed a status line, which tells how much of the plan is used.
    fn draws_a_status_line(&self) -> bool;

    /// What stands behind either of these for a run with `model`.
    fn takes_model(&self, model: &ModelName) -> String;

    /// The rules of a run that reads none of the instruction files `files` name and writes in none of
    /// `unwritten`, for its settings: patterns of whole paths. `None` where it cannot be told: such a run is
    /// not started.
    fn leaves_out(&self, files: &[String], unwritten: &[String]) -> Option<Map<String, Value>>;

    /// The first version that keeps to [`leaves_out`](Self::leaves_out).
    fn leaves_out_since(&self) -> Option<[u16; 3]>;

    /// The status it leaves with where it refuses to go on with a conversation.
    fn refuses_with(&self) -> u8;

    /// The option by which it takes the file of [`SETTINGS_OF_THE_LINE`], where that variable is set.
    fn takes_settings(&self) -> String;

    /// The same as one argument, for the file `settings` of the run, where no shell starts it.
    fn settings_word(&self, settings: &'static str) -> Word;

    /// The variable by which its hooks find the folder of their run, where what they are declared with may not
    /// change from one run to the next.
    fn names_the_folder_in(&self) -> Option<&'static str>;

    /// Its whole call for a run whose rules Atlas names, without the message. What it is handed stands in
    /// [`RULED_FOLDER`]. `None` where it cannot be held to all of that: it is not started then.
    fn ruled_call(&self, run: &RuledWords<'_>) -> Option<RuledCall>;

    fn holds_a_limit_by(&self) -> HoldsBy;

    /// Whether a stop of the turn leaves a command running that the turn had started.
    fn leaves_commands_at_a_stop(&self) -> bool;

    /// How long its input line may stand before its first report, where its hooks are heard at all.
    fn is_heard_within(&self) -> Duration;

    /// Whether it tells that a conversation is open before the first message is worked on.
    fn is_heard_before_a_message(&self) -> bool;

    /// Whether a command that stands in its call runs, and is not handed to its model as words.
    fn runs_a_command_of_its_call(&self) -> bool;

    /// Which of its events are reported, how long it waits for each, and what it does with one that fails.
    fn hooks(&self, line: &dyn Fn(HookWay) -> HookLine, judged: IsJudged) -> Map<String, Value>;

    /// The files of one run. `None` where nothing would stand in them.
    fn handed(&self, what: ToHandOver<'_>) -> Option<Handed>;

    /// What a report names beside what it tells.
    fn named(&self, written: &[u8]) -> Named;

    /// `None` for a form this does not know, as of a newer version.
    fn report(&self, written: &[u8]) -> Option<Report>;

    /// The call that a report is of which cannot be read whole: how it begins and how it ends.
    fn call_cut_off(&self, head: &[u8], tail: &[u8]) -> Option<ToolCall>;

    /// Whether the program wrote a prompt to itself, and goes on with the work of the message before.
    fn is_its_own_prompt(&self, text: &str) -> bool;

    /// `None` where its hooks tell all that its file of the conversation does.
    fn follows_record(&self) -> Option<Box<dyn FollowsRecord>>;

    /// The folder all its conversations are kept below, where `file` stands as its file of `session` would.
    fn folder_of_records<'a>(&self, file: &'a Path, session: &SessionName) -> Option<&'a Path>;

    /// Where below the person's home it keeps its conversations, a folder for each day in one for each month and
    /// year. `None` where none has to be looked for, as Atlas named it.
    fn keeps_by_day_in(&self) -> Option<&'static str>;

    /// Which conversation a file is of and where it began, from how the file begins. `None` also for one that an
    /// agent began and no person.
    fn begun_in(&self, beginning: &[u8]) -> Option<BegunIn>;

    /// What the person said first and when, from how a conversation's file begins.
    fn began(&self, beginning: &[u8], session: &SessionName) -> Option<(String, SaidAt)>;

    /// The person's own commands, as the program wrote them down where a conversation's file begins. Empty where it
    /// does not tell them.
    fn own_commands(&self, beginning: &[u8]) -> Vec<OwnCommand>;

    /// The version that wrote last, from how a conversation's file ends. `None` where it does not say.
    fn ran_last(&self, end: &[u8]) -> Option<String>;

    /// The model that answered last, from how a conversation's file ends. `None` as well where nobody asks for it.
    fn model_last(&self, end: &[u8]) -> Option<LastModel>;

    /// All that is known of what was said before, in the words of a conversation. It begins with
    /// [`Said::Open`](crate::Said::Open), which says whether that is all.
    fn said_before(&self, record: &Record<'_>) -> Vec<Heard>;

    /// The answer its hook prints. `None` where it takes no such leave: the question stays in the terminal.
    fn answer(&self, asked: &Answering<'_>, decision: Decision<'_>) -> Option<String>;

    /// What a hook prints before a call to have it held back, on one line. The agent reads `reason`.
    fn refuses_a_call(&self, reason: &str) -> String;

    /// The same to have the person asked. `None` where a hook cannot say so: the call is refused then.
    fn has_a_call_asked(&self) -> Option<String>;

    /// The same to let it go unasked. `None` where a hook cannot say so: the program decides then.
    fn lets_a_call_go(&self) -> Option<String>;

    /// Whether `tool` is one of the server that this run knows as `server`.
    fn is_tool_of(&self, tool: &str, server: &str) -> bool;

    fn step(&self, given: &ToolGiven<'_>, is_atlas: bool) -> Step;

    /// `None` for a question or a plan in a form this does not know.
    fn wanted(&self, given: &ToolGiven<'_>) -> Option<Wanted>;

    /// What the drawn screen shows, from its top.
    fn input_line(&self, rows: &[DrawnRow<'_>]) -> InputLine;

    /// What it asks before it begins, where [`TalkProgram::input_line`] found a menu.
    fn first_question(&self, rows: &[DrawnRow<'_>]) -> FirstQuestion;

    /// Whether `words`, which stand in the input line without their spaces, are its mark for `message`.
    fn is_a_mark_for(&self, words: &str, message: &str) -> bool;
}

impl fmt::Debug for dyn AgentProgram + '_ {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.command())
    }
}

impl fmt::Debug for dyn TalkProgram + '_ {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.command())
    }
}

impl PartialEq for dyn TalkProgram + '_ {
    fn eq(&self, other: &Self) -> bool {
        self.command() == other.command()
    }
}

impl Eq for dyn TalkProgram + '_ {}

impl PartialEq for dyn AgentProgram + '_ {
    fn eq(&self, other: &Self) -> bool {
        self.command() == other.command()
    }
}

impl Eq for dyn AgentProgram + '_ {}
