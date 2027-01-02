//! Codex. In a terminal it is Codex itself, as its source reads at `rust-v0.180.0`.

mod answer;
mod called;
mod calls;
mod drawn_line;
mod handed;
mod kept;
pub mod offered;
mod patch;
pub mod plan_use;
mod record;
mod report;
mod script;
mod step;
mod told_lines;
mod toml_words;
mod unended;

pub use calls::CallsOfCodex;
pub use handed::{address_may_be_seen, command_may_be_seen};
pub use told_lines::ASKED_BY;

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

const COMMAND: &str = "codex";
const WORD: ShellWord = ShellWord {
    command: COMMAND,
    folder_variable: "CODEX_HOME",
    // What it is handed adds to any other, so these alone: they have it take its settings, its model or its
    // work from somewhere else.
    other_settings: "*--profile*|*' -p'*|*--remote*|*--oss*|*--local-provider*|*--cloud*",
};

pub(crate) const PROGRAM: Program = Program {
    id: "codex-acp",
    name: "Codex",
    tool: "codex",
    mark: Mark::Plain,
    provider: "OpenAI",
    command: COMMAND,
    sign_in_command: Some("codex login"),
    settings_make_it_ask: false,
    reads_servers_from: Some("codex-config"),
    asking_mode: "read-only",
    opens_in: OpensIn::AskingMode,
    mode_news: ModeNews::MaybeNone,
    running_turn: RunningTurn::GoesOnUnasked,
    task_picks_account: false,
    asks_to_trust_hooks: true,
};

/// Codex as the person has it in their terminal.
#[derive(Debug, Clone, Copy)]
pub struct Codex;

impl AgentProgram for Codex {
    fn name(&self) -> &'static str {
        PROGRAM.name
    }

    fn command(&self) -> &'static str {
        COMMAND
    }

    fn account_variable(&self) -> Option<&'static str> {
        None
    }

    fn asks_who(&self, _: OnAccount, tell: Tells<'_>) -> AsksWho {
        AsksWho {
            finds: format!("command -v {COMMAND}"),
            asks: format!(
                "atlas_told=$({COMMAND} login status </dev/null); atlas_left=$?; {}",
                tell("told", "$atlas_left:${atlas_told}")
            ),
        }
    }

    /// It names no address.
    fn who_it_named(&self, said: &SignInSaid<'_>) -> SignIn {
        match said.status {
            "0" => SignIn::SignedIn { address: None },
            "1" => SignIn::SignedOut,
            _ => SignIn::Unclear,
        }
    }
}

impl TalkProgram for Codex {
    fn is_itself(&self, called: Called) -> String {
        let opens = match called {
            // A folder they export holds for whatever is started here, and Atlas shows no account of it.
            Called::ByTheWord | Called::PastTheirWord => WORD.what_it_runs(),
            Called::OnAnAccount => WORD.what_is_on_the_path(),
        };
        format!(r#"[ "{opens}" = {COMMAND} ]"#)
    }

    /// No option names a new conversation: its first report does.
    fn begins(&self, _: &str) -> String {
        String::new()
    }

    fn goes_on(&self, session: &str) -> String {
        format!(" resume {session}")
    }

    fn names_its_conversations(&self) -> bool {
        true
    }

    fn draws_a_status_line(&self) -> bool {
        false
    }

    fn takes_model(&self, model: &ModelName) -> String {
        format!(" --model '{}'", model.as_str())
    }

    /// It reads `AGENTS.md` whatever its settings say.
    fn leaves_out(&self, _: &[String], _: &[String]) -> Option<Map<String, Value>> {
        None
    }

    fn leaves_out_since(&self) -> Option<[u16; 3]> {
        None
    }

    fn refuses_with(&self) -> u8 {
        1
    }

    fn takes_settings(&self) -> String {
        format!(r#" ${{{SETTINGS_OF_THE_LINE}:+"--config=$(/bin/cat "${SETTINGS_OF_THE_LINE}")"}}"#)
    }

    fn settings_word(&self, settings: &'static str) -> Word {
        Word::of("--config=", TextOfWord::WhatStandsIn(settings))
    }

    fn names_the_folder_in(&self) -> Option<&'static str> {
        Some(handed::FOLDER_VARIABLE)
    }

    fn ruled_call(&self, run: &RuledWords<'_>) -> Option<RuledCall> {
        called::ruled_call(run)
    }

    /// It takes no question from a hook before a call, and tells of no file that it reads in its shell.
    fn holds_a_limit_by(&self) -> HoldsBy {
        HoldsBy::ItsCall
    }

    /// It ends one of a turn only where the person has it end them all.
    fn leaves_commands_at_a_stop(&self) -> bool {
        true
    }

    /// Its first hook runs as its first turn begins, which may be after its servers have started.
    fn is_heard_within(&self) -> Duration {
        Duration::from_secs(10)
    }

    fn is_heard_before_a_message(&self) -> bool {
        false
    }

    fn runs_a_command_of_its_call(&self) -> bool {
        false
    }

    fn hooks(&self, line: &dyn Fn(HookWay) -> HookLine, judged: IsJudged) -> Map<String, Value> {
        handed::hooks(line, judged)
    }

    fn handed(&self, what: ToHandOver<'_>) -> Option<Handed> {
        handed::handed(&what)
    }

    fn named(&self, written: &[u8]) -> Named {
        report::named(written)
    }

    fn report(&self, written: &[u8]) -> Option<Report> {
        report::report(written)
    }

    fn call_cut_off(&self, _: &[u8], _: &[u8]) -> Option<ToolCall> {
        None
    }

    fn is_its_own_prompt(&self, _: &str) -> bool {
        false
    }

    fn follows_record(&self) -> Option<Box<dyn FollowsRecord>> {
        Some(Box::new(record::Following::default()))
    }

    fn folder_of_records<'a>(&self, file: &'a Path, session: &SessionName) -> Option<&'a Path> {
        record::folder_of_records(file, session)
    }

    fn keeps_by_day_in(&self) -> Option<&'static str> {
        Some(".codex/sessions")
    }

    fn begun_in(&self, beginning: &[u8]) -> Option<BegunIn> {
        record::begun_in(beginning)
    }

    fn began(&self, beginning: &[u8], session: &SessionName) -> Option<(String, SaidAt)> {
        record::began(beginning, session)
    }

    fn own_commands(&self, _: &[u8]) -> Vec<OwnCommand> {
        Vec::new()
    }

    fn ran_last(&self, _: &[u8]) -> Option<String> {
        None
    }

    fn model_last(&self, end: &[u8]) -> Option<LastModel> {
        record::model_last(end)
    }

    fn said_before(&self, record: &Record<'_>) -> Vec<Heard> {
        record::said_before(record)
    }

    fn answer(&self, _: &Answering<'_>, decision: Decision<'_>) -> Option<String> {
        answer::answer(&decision)
    }

    fn refuses_a_call(&self, reason: &str) -> String {
        let told = json!({
            "hookEventName": "PreToolUse", "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        });
        json!({ "hookSpecificOutput": told }).to_string()
    }

    /// Codex knows the word of a hook for it and takes it from none.
    fn has_a_call_asked(&self) -> Option<String> {
        None
    }

    fn lets_a_call_go(&self) -> Option<String> {
        None
    }

    fn is_tool_of(&self, tool: &str, server: &str) -> bool {
        step::is_tool_of(tool, server)
    }

    fn step(&self, given: &ToolGiven<'_>, is_atlas: bool) -> Step {
        step::step(given, is_atlas)
    }

    fn wanted(&self, given: &ToolGiven<'_>) -> Option<Wanted> {
        Some(step::wanted(given))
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
