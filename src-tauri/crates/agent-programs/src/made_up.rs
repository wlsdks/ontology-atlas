//! An agent program that no one has, for the tests: whatever Atlas does with a task has to hold for the next
//! program too. It names its conversations itself, as Codex does, and its hooks are never heard.

use std::path::Path;
use std::time::Duration;

use agent_talk::program::{
    AgentProgram, Answering, AsksWho, BegunIn, Called, Decision, DrawnRow, FollowsRecord, Handed,
    HoldsBy, HookLine, HookWay, InputLine, IsJudged, LastModel, ModelName, Named, OnAccount,
    OwnCommand, Record, Report, RuledCall, RuledWords, SignIn, SignInSaid, TalkProgram, Tells,
    ToHandOver, ToolCall, ToolGiven, Word,
};
use agent_talk::{FirstQuestion, Heard, SaidAt, SessionName, Step, Wanted};
use serde_json::{Map, Value};

use crate::Codex;

#[derive(Debug, Clone, Copy)]
pub struct MadeUp;

impl AgentProgram for MadeUp {
    fn name(&self) -> &'static str {
        "Made-up"
    }

    fn command(&self) -> &'static str {
        "made-up"
    }

    fn account_variable(&self) -> Option<&'static str> {
        None
    }

    fn asks_who(&self, _: OnAccount, _: Tells<'_>) -> AsksWho {
        AsksWho {
            finds: format!("command -v {}", self.command()),
            asks: String::new(),
        }
    }

    fn who_it_named(&self, _: &SignInSaid<'_>) -> SignIn {
        SignIn::NotAsked
    }
}

impl TalkProgram for MadeUp {
    fn is_itself(&self, _: Called) -> String {
        "false".to_owned()
    }

    fn begins(&self, session: &str) -> String {
        Codex.begins(session)
    }

    fn goes_on(&self, session: &str) -> String {
        Codex.goes_on(session)
    }

    fn names_its_conversations(&self) -> bool {
        Codex.names_its_conversations()
    }

    fn draws_a_status_line(&self) -> bool {
        Codex.draws_a_status_line()
    }

    fn takes_model(&self, model: &ModelName) -> String {
        Codex.takes_model(model)
    }

    fn leaves_out(&self, files: &[String], unwritten: &[String]) -> Option<Map<String, Value>> {
        Codex.leaves_out(files, unwritten)
    }

    fn leaves_out_since(&self) -> Option<[u16; 3]> {
        Codex.leaves_out_since()
    }

    fn refuses_with(&self) -> u8 {
        Codex.refuses_with()
    }

    fn takes_settings(&self) -> String {
        Codex.takes_settings()
    }

    fn settings_word(&self, settings: &'static str) -> Word {
        Codex.settings_word(settings)
    }

    fn names_the_folder_in(&self) -> Option<&'static str> {
        Codex.names_the_folder_in()
    }

    fn ruled_call(&self, run: &RuledWords<'_>) -> Option<RuledCall> {
        Codex.ruled_call(run)
    }

    fn holds_a_limit_by(&self) -> HoldsBy {
        Codex.holds_a_limit_by()
    }

    fn leaves_commands_at_a_stop(&self) -> bool {
        Codex.leaves_commands_at_a_stop()
    }

    fn is_heard_within(&self) -> Duration {
        Codex.is_heard_within()
    }

    fn is_heard_before_a_message(&self) -> bool {
        Codex.is_heard_before_a_message()
    }

    fn runs_a_command_of_its_call(&self) -> bool {
        Codex.runs_a_command_of_its_call()
    }

    fn hooks(&self, line: &dyn Fn(HookWay) -> HookLine, judged: IsJudged) -> Map<String, Value> {
        Codex.hooks(line, judged)
    }

    fn handed(&self, what: ToHandOver<'_>) -> Option<Handed> {
        Codex.handed(what)
    }

    fn named(&self, written: &[u8]) -> Named {
        Codex.named(written)
    }

    fn report(&self, written: &[u8]) -> Option<Report> {
        Codex.report(written)
    }

    fn call_cut_off(&self, head: &[u8], tail: &[u8]) -> Option<ToolCall> {
        Codex.call_cut_off(head, tail)
    }

    fn is_its_own_prompt(&self, text: &str) -> bool {
        Codex.is_its_own_prompt(text)
    }

    fn follows_record(&self) -> Option<Box<dyn FollowsRecord>> {
        Codex.follows_record()
    }

    fn folder_of_records<'a>(&self, file: &'a Path, session: &SessionName) -> Option<&'a Path> {
        Codex.folder_of_records(file, session)
    }

    fn keeps_by_day_in(&self) -> Option<&'static str> {
        None
    }

    fn begun_in(&self, beginning: &[u8]) -> Option<BegunIn> {
        Codex.begun_in(beginning)
    }

    fn began(&self, beginning: &[u8], session: &SessionName) -> Option<(String, SaidAt)> {
        Codex.began(beginning, session)
    }

    fn own_commands(&self, beginning: &[u8]) -> Vec<OwnCommand> {
        Codex.own_commands(beginning)
    }

    fn ran_last(&self, end: &[u8]) -> Option<String> {
        Codex.ran_last(end)
    }

    fn model_last(&self, end: &[u8]) -> Option<LastModel> {
        Codex.model_last(end)
    }

    fn said_before(&self, record: &Record<'_>) -> Vec<Heard> {
        Codex.said_before(record)
    }

    fn answer(&self, asked: &Answering<'_>, decision: Decision<'_>) -> Option<String> {
        Codex.answer(asked, decision)
    }

    fn refuses_a_call(&self, reason: &str) -> String {
        Codex.refuses_a_call(reason)
    }

    fn has_a_call_asked(&self) -> Option<String> {
        Codex.has_a_call_asked()
    }

    fn lets_a_call_go(&self) -> Option<String> {
        Codex.lets_a_call_go()
    }

    fn is_tool_of(&self, tool: &str, server: &str) -> bool {
        Codex.is_tool_of(tool, server)
    }

    fn step(&self, given: &ToolGiven<'_>, is_atlas: bool) -> Step {
        Codex.step(given, is_atlas)
    }

    fn wanted(&self, given: &ToolGiven<'_>) -> Option<Wanted> {
        Codex.wanted(given)
    }

    fn input_line(&self, rows: &[DrawnRow<'_>]) -> InputLine {
        Codex.input_line(rows)
    }

    fn first_question(&self, rows: &[DrawnRow<'_>]) -> FirstQuestion {
        Codex.first_question(rows)
    }

    fn is_a_mark_for(&self, words: &str, message: &str) -> bool {
        Codex.is_a_mark_for(words, message)
    }
}
