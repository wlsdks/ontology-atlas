//! Claude: Claude Code itself, in a terminal.

mod address;
mod answer;
mod called;
mod composed_folder;
mod drawn_line;
mod handed;
mod offers;
mod own_commands;
mod record;
mod report;
mod sign_in;
mod status_line;
mod step;
mod tool_words;

use std::path::Path;
use std::time::Duration;

use agent_talk::program::{
    AgentProgram, Answering, AsksWho, BegunIn, Called, Decision, DrawnRow, FollowsRecord, Handed,
    HoldsBy, HookLine, HookWay, InputLine, IsJudged, LastModel, ModelName, Named, OnAccount,
    OwnCommand, Record, Report, RuledCall, RuledWords, SETTINGS_OF_THE_LINE, SignIn, SignInSaid,
    TalkProgram, Tells, TextOfWord, ToHandOver, ToolCall, ToolGiven, Word,
};
use agent_talk::{FirstQuestion, Heard, SaidAt, SessionName, Step, Wanted};
use serde_json::{Map, Value, json};

use crate::shell_word::ShellWord;
use crate::{Mark, ModeNews, OpensIn, Program, RunningTurn};

pub use tool_words::TOOLS_OF_THE_HAND;

const COMMAND: &str = "claude";
/// Which folder Claude Code keeps an account in.
const ACCOUNT_FOLDER: &str = "CLAUDE_CONFIG_DIR";
const WORD: ShellWord = ShellWord {
    command: COMMAND,
    folder_variable: ACCOUNT_FOLDER,
    // Of two settings files it takes the last.
    other_settings: "*--setting*",
};
/// Claude Code tells itself of what ran in the background in a prompt of its own, and goes on with the work of
/// the message before.
const ITS_OWN_PROMPT: &str = "<task-notification>";

pub(crate) const PROGRAM: Program = Program {
    id: "claude-acp",
    name: "Claude",
    tool: "claudeCode",
    mark: Mark::ItsMakers,
    provider: "Anthropic",
    command: COMMAND,
    sign_in_command: None,
    settings_make_it_ask: true,
    reads_servers_from: None,
    asking_mode: "default",
    opens_in: OpensIn::LastSeen,
    mode_news: ModeNews::BeforeTheAnswer,
    running_turn: RunningTurn::AsksFromNowOn,
    task_picks_account: true,
    asks_to_trust_hooks: false,
};

/// Claude Code as the person has it in their terminal, as of 2.1.358.
#[derive(Debug, Clone, Copy)]
pub struct ClaudeCode;

impl AgentProgram for ClaudeCode {
    fn name(&self) -> &'static str {
        "Claude Code"
    }

    fn command(&self) -> &'static str {
        COMMAND
    }

    fn account_variable(&self) -> Option<&'static str> {
        Some(ACCOUNT_FOLDER)
    }

    fn asks_who(&self, on: OnAccount, tells: Tells<'_>) -> AsksWho {
        sign_in::asks_who(on, tells)
    }

    fn who_it_named(&self, said: &SignInSaid<'_>) -> SignIn {
        sign_in::who_it_named(said)
    }
}

impl TalkProgram for ClaudeCode {
    fn is_itself(&self, called: Called) -> String {
        let opens = match called {
            Called::ByTheWord => WORD.whose(),
            Called::OnAnAccount => WORD.what_is_on_the_path(),
            Called::PastTheirWord => WORD.what_it_runs(),
        };
        format!(r#"[ "{opens}" = {COMMAND} ]"#)
    }

    fn begins(&self, session: &str) -> String {
        format!(" --session-id {session}")
    }

    fn goes_on(&self, session: &str) -> String {
        format!(" --resume {session}")
    }

    fn names_its_conversations(&self) -> bool {
        false
    }

    fn draws_a_status_line(&self) -> bool {
        true
    }

    fn takes_model(&self, model: &ModelName) -> String {
        format!(" --model '{}'", model.as_str())
    }

    fn leaves_out(&self, files: &[String], unwritten: &[String]) -> Option<Map<String, Value>> {
        // One `/` more has it begin at the root of the disk.
        let deny = unwritten.iter().map(|path| format!("Edit(/{path})"));
        let deny: Vec<String> = deny.collect();
        Some(Map::from_iter([
            ("claudeMdExcludes".to_owned(), json!(files)),
            ("permissions".to_owned(), json!({ "deny": deny })),
        ]))
    }

    /// One before it reads a rule behind a link all the same.
    fn leaves_out_since(&self) -> Option<[u16; 3]> {
        Some([2, 1, 239])
    }

    fn refuses_with(&self) -> u8 {
        1
    }

    fn takes_settings(&self) -> String {
        format!(r#" ${{{SETTINGS_OF_THE_LINE}:+"--settings=${SETTINGS_OF_THE_LINE}"}}"#)
    }

    fn settings_word(&self, settings: &'static str) -> Word {
        Word::of("--settings=", TextOfWord::FileOfTheRun(settings))
    }

    fn names_the_folder_in(&self) -> Option<&'static str> {
        None
    }

    fn ruled_call(&self, run: &RuledWords<'_>) -> Option<RuledCall> {
        Some(called::ruled_call(run))
    }

    fn holds_a_limit_by(&self) -> HoldsBy {
        HoldsBy::ItsHooks
    }

    fn leaves_commands_at_a_stop(&self) -> bool {
        false
    }

    /// Its first hook runs before the input line is drawn, and may wait for hooks of the person's own.
    fn is_heard_within(&self) -> Duration {
        Duration::from_secs(5)
    }

    fn is_heard_before_a_message(&self) -> bool {
        true
    }

    fn runs_a_command_of_its_call(&self) -> bool {
        true
    }

    fn hooks(&self, line: &dyn Fn(HookWay) -> HookLine, judged: IsJudged) -> Map<String, Value> {
        handed::hooks(line, judged)
    }

    fn handed(&self, what: ToHandOver<'_>) -> Option<Handed> {
        handed::handed(what)
    }

    fn named(&self, written: &[u8]) -> Named {
        report::named(written)
    }

    fn report(&self, written: &[u8]) -> Option<Report> {
        report::report(written)
    }

    fn call_cut_off(&self, head: &[u8], tail: &[u8]) -> Option<ToolCall> {
        report::call_in(head, tail)
    }

    fn is_its_own_prompt(&self, text: &str) -> bool {
        text.trim_start().starts_with(ITS_OWN_PROMPT)
    }

    fn follows_record(&self) -> Option<Box<dyn FollowsRecord>> {
        None
    }

    fn folder_of_records<'a>(&self, file: &'a Path, session: &SessionName) -> Option<&'a Path> {
        record::folder_of_records(file, session)
    }

    fn keeps_by_day_in(&self) -> Option<&'static str> {
        None
    }

    fn begun_in(&self, _: &[u8]) -> Option<BegunIn> {
        None
    }

    fn began(&self, beginning: &[u8], session: &SessionName) -> Option<(String, SaidAt)> {
        record::began(beginning, session)
    }

    fn own_commands(&self, beginning: &[u8]) -> Vec<OwnCommand> {
        own_commands::told(beginning)
    }

    fn ran_last(&self, end: &[u8]) -> Option<String> {
        record::ran_last(end)
    }

    fn model_last(&self, _: &[u8]) -> Option<LastModel> {
        None
    }

    fn said_before(&self, record: &Record<'_>) -> Vec<Heard> {
        record::said_before(record)
    }

    fn answer(&self, asked: &Answering<'_>, decision: Decision<'_>) -> Option<String> {
        answer::answer(asked, &decision)
    }

    fn refuses_a_call(&self, reason: &str) -> String {
        answer::before_a_call("deny", Some(reason))
    }

    fn has_a_call_asked(&self) -> Option<String> {
        Some(answer::before_a_call("ask", None))
    }

    fn lets_a_call_go(&self) -> Option<String> {
        Some(answer::before_a_call("allow", None))
    }

    fn is_tool_of(&self, tool: &str, server: &str) -> bool {
        step::is_tool_of(tool, server)
    }

    fn step(&self, given: &ToolGiven<'_>, is_atlas: bool) -> Step {
        step::step(given, is_atlas)
    }

    fn wanted(&self, given: &ToolGiven<'_>) -> Option<Wanted> {
        tool_words::wanted(given)
    }

    fn input_line(&self, rows: &[DrawnRow<'_>]) -> InputLine {
        drawn_line::input_line(rows)
    }

    fn first_question(&self, rows: &[DrawnRow<'_>]) -> FirstQuestion {
        drawn_line::first_question(rows)
    }

    fn is_a_mark_for(&self, words: &str, message: &str) -> bool {
        drawn_line::is_a_mark_for(words, message)
    }
}
