//! How Codex is called for a run whose rules Atlas names.

use agent_talk::TurnLimit;
use agent_talk::program::{
    Attaches, FilesOfRun, Mode, RuledCall, RuledWords, Settings, TextOfWord, Tools, Word,
};

/// Their settings may have a model answer in their place.
const THE_PERSON_ANSWERS: &str = r#"approvals_reviewer="user""#;

fn sandbox(sandbox: &'static str, asks: &'static str) -> Vec<Word> {
    let words = ["--sandbox", sandbox, "--ask-for-approval", asks];
    words.map(Word::plain).into()
}

fn config(text: String) -> Word {
    Word::of("--config=", TextOfWord::Quoted(text))
}

/// `None` where its options cannot hold it to that: it reads the person's settings whatever it is told, it
/// always has its shell, and its instructions would take the place of the person's own. No option keeps it from taking up what a message names, as a skill.
pub(super) fn ruled_call(run: &RuledWords<'_>) -> Option<RuledCall> {
    let FilesOfRun {
        settings,
        servers,
        instructions: None,
    } = run.files
    else {
        return None;
    };
    let is_held = run.settings == Settings::ThePersons
        && run.tools == Tools::TheUsual
        && run.attaches == Attaches::WhatIsNamed;
    if !is_held {
        return None;
    }
    let asks_in = |of: &'static str| {
        let mut words = sandbox(of, "on-request");
        words.push(config(THE_PERSON_ANSWERS.to_owned()));
        words
    };
    let mut words = match (run.limit, run.mode) {
        (TurnLimit::ReadsOnly, _) | (_, Mode::Plans) => sandbox("read-only", "never"),
        // Codex has no mode of the last two, so each asks.
        (TurnLimit::AsksEachWrite, _)
        | (_, Mode::Asks | Mode::DeniesWhatWouldAsk | Mode::BypassesPermissions) => {
            asks_in("read-only")
        }
        (TurnLimit::Follows, Mode::ThePersons) => Vec::new(),
        (TurnLimit::Follows, Mode::AcceptsEdits) => asks_in("workspace-write"),
        (TurnLimit::Follows, Mode::Auto) => vec![Word::plain("--approve-for-me")],
    };
    if let Some(model) = run.model {
        let model = TextOfWord::Quoted(model.as_str().to_owned());
        words.extend([Word::plain("--model"), Word::of("", model)]);
    }
    if let Some(effort) = run.effort {
        words.push(config(format!(
            r#"model_reasoning_effort="{}""#,
            effort.as_str()
        )));
    }
    let handed = [settings, servers].map(TextOfWord::WhatStandsIn);
    words.extend(handed.map(|text| Word::of("--config=", text)));
    // Its sandbox holds no server, so the tools of ours that write ask as well. It stands behind the servers,
    // since Codex takes these in order and a whole table takes the place of what stood.
    if let Some(server) = run.atlas_server.filter(|_| run.limit > TurnLimit::Follows) {
        let is_plain = |letter: char| letter.is_ascii_alphanumeric() || matches!(letter, '-' | '_');
        if !server.chars().all(is_plain) {
            return None;
        }
        words.push(config(format!(
            r#"mcp_servers.{server}.default_tools_approval_mode="writes""#
        )));
    }
    Some(RuledCall {
        variables: &[],
        command: super::COMMAND,
        starts: run.starts.to_owned(),
        words,
    })
}
