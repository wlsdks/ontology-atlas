//! How Claude Code is called for a run whose rules Atlas names.

use agent_talk::program::{
    Attaches, FilesOfRun, Mode, RuledCall, RuledWords, Settings, TextOfWord, Tools, Word,
};

const ATTACHES_NOTHING: &[&str] = &["CLAUDE_CODE_DISABLE_ATTACHMENTS"];
/// Without a tool it answers from the message alone and leaves nothing behind: it opens no file that an
/// `@path` in the message names, reads no notes for the agent, and writes no record of what was said.
const ALONE: &[&str] = &[
    "CLAUDE_CODE_DISABLE_ATTACHMENTS",
    "CLAUDE_CODE_DISABLE_CLAUDE_MDS",
    "CLAUDE_CODE_SKIP_PROMPT_HISTORY",
];

/// The settings come last, so that no list of another option takes in what follows.
pub(super) fn ruled_call(run: &RuledWords<'_>) -> RuledCall {
    let variables = match (run.tools, run.attaches) {
        (Tools::TheUsual, Attaches::WhatIsNamed) => &[],
        (Tools::TheUsual, Attaches::Nothing) => ATTACHES_NOTHING,
        (Tools::None, _) => ALONE,
    };
    let mut words = Vec::new();
    let mode = match run.mode {
        Mode::ThePersons => None,
        Mode::Asks => Some("default"),
        Mode::AcceptsEdits => Some("acceptEdits"),
        Mode::Plans => Some("plan"),
        Mode::Auto => Some("auto"),
        Mode::DeniesWhatWouldAsk => Some("dontAsk"),
        Mode::BypassesPermissions => Some("bypassPermissions"),
    };
    if let Some(mode) = mode {
        words.extend(["--permission-mode", mode].map(Word::plain));
    }
    if let Some(model) = run.model {
        let model = TextOfWord::Quoted(model.as_str().to_owned());
        words.extend([Word::plain("--model"), Word::of("", model)]);
    }
    if let Some(effort) = run.effort {
        let effort = TextOfWord::Quoted(effort.as_str().to_owned());
        words.extend([Word::plain("--effort"), Word::of("", effort)]);
    }
    let in_quotes = |text| Word::of("", TextOfWord::InDoubleQuotes(text));
    if run.settings == Settings::TheRulesAlone {
        words.extend([Word::plain("--setting-sources"), in_quotes("")]);
    }
    if run.tools == Tools::None {
        words.extend([Word::plain("--tools"), in_quotes("")]);
        words.extend(["--strict-mcp-config", "--disable-slash-commands"].map(Word::plain));
        words.extend([Word::plain("--disallowedTools"), in_quotes("mcp__*")]);
    }
    let FilesOfRun {
        settings,
        servers,
        instructions,
    } = run.files;
    let file = |before, file| Word::of(before, TextOfWord::FileOfTheRun(file));
    if let Some(instructions) = instructions {
        let option = Word::plain("--append-system-prompt-file");
        words.extend([option, file("", instructions)]);
    }
    words.extend([Word::plain("--mcp-config"), file("", servers)]);
    words.push(file("--settings=", settings));
    RuledCall {
        variables,
        command: super::COMMAND,
        starts: run.starts.to_owned(),
        words,
    }
}
