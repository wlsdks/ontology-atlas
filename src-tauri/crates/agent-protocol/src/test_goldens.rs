//! The recordings of `turn-engine/tests/goldens/`: what the page's client said, heard and made of it.
#![expect(
    clippy::panic,
    clippy::expect_used,
    reason = "only tests are built with it, and a recording that does not read fails them"
)]

use serde_json::Value;

macro_rules! goldens {
    ($($name:literal),* $(,)?) => {
        [$(($name, include_str!(concat!("../../turn-engine/tests/goldens/", $name, ".trace")))),*]
    };
}

pub const GOLDENS: [(&str, &str); 15] = goldens![
    "agent-errors",
    "broken-lines",
    "claude-history",
    "codex-history",
    "odd-shapes",
    "permission-answers",
    "permission-correlated",
    "permission-names",
    "permission-programs",
    "start",
    "turn-allowed",
    "turn-cancelled",
    "turn-refused",
    "unknown",
    "updates",
];

/// Lines of a real program, which the page never read here: they hold the types and no reading.
pub const PROGRAMS: [(&str, &str); 38] = goldens![
    "programs/claude-agent-acp-0.119.2/allow-sent-after-cancel",
    "programs/claude-agent-acp-0.119.2/background-agent-asks-inside-the-turn",
    "programs/claude-agent-acp-0.119.2/background-agent-behind-a-card-then-speech-after-the-turn",
    "programs/claude-agent-acp-0.119.2/cancel-after-a-full-pipe",
    "programs/claude-agent-acp-0.119.2/cancel-and-card-answered-cancelled",
    "programs/claude-agent-acp-0.119.2/cancel-and-card-not-answered",
    "programs/claude-agent-acp-0.119.2/cancel-glued-to-a-broken-line",
    "programs/claude-agent-acp-0.119.2/cancel-on-the-heels-of-allow",
    "programs/claude-agent-acp-0.119.2/cancel-while-atlas-does-not-read",
    "programs/claude-agent-acp-0.119.2/cancel-withdraws-a-background-agents-card",
    "programs/claude-agent-acp-0.119.2/cancelled-answer-without-a-cancel",
    "programs/claude-agent-acp-0.119.2/card-with-no-turn-open",
    "programs/claude-agent-acp-0.119.2/eight-reads-held-behind-a-card",
    "programs/claude-agent-acp-0.119.2/killed-while-text-streams",
    "programs/claude-agent-acp-0.119.2/killed-with-a-card-open",
    "programs/claude-agent-acp-0.119.2/loaded-after-the-kill",
    "programs/claude-agent-acp-0.119.2/loaded-after-the-second-kill",
    "programs/claude-agent-acp-0.119.2/mode-narrowed-in-the-turn",
    "programs/claude-agent-acp-0.119.2/start",
    "programs/claude-agent-acp-0.119.2/tool-server-calls",
    "programs/claude-agent-acp-0.119.2/two-writes-in-one-message",
    "programs/codex-acp-2.18.0/allow-sent-after-cancel",
    "programs/codex-acp-2.18.0/cancel-after-a-full-pipe",
    "programs/codex-acp-2.18.0/cancel-and-card-answered-cancelled",
    "programs/codex-acp-2.18.0/cancel-and-card-not-answered",
    "programs/codex-acp-2.18.0/cancel-on-the-heels-of-allow",
    "programs/codex-acp-2.18.0/cancel-while-atlas-does-not-read",
    "programs/codex-acp-2.18.0/cancelled-answer-without-a-cancel",
    "programs/codex-acp-2.18.0/killed-while-text-streams",
    "programs/codex-acp-2.18.0/killed-with-a-card-open",
    "programs/codex-acp-2.18.0/loaded-after-text-was-cut",
    "programs/codex-acp-2.18.0/loaded-after-the-kill",
    "programs/codex-acp-2.18.0/mode-narrowed-in-the-turn",
    "programs/codex-acp-2.18.0/refused",
    "programs/codex-acp-2.18.0/start",
    "programs/codex-acp-2.18.0/tool-server-calls",
    "programs/codex-acp-2.18.0/two-writes-in-one-message",
    "programs/codex-acp-2.18.0/work-after-the-turn",
];

/// A cancel Atlas would have written behind half a line: broken on purpose, so no line of Atlas.
pub const GLUED: &str = "programs/claude-agent-acp-0.119.2/cancel-glued-to-a-broken-line";

pub fn all_goldens() -> impl Iterator<Item = (&'static str, &'static str)> {
    GOLDENS.into_iter().chain(PROGRAMS)
}

pub enum Entry<'a> {
    FromAtlas(&'a str),
    FromAgent(String),
    Reading(Value),
}

pub fn entries(golden: &str) -> impl Iterator<Item = Entry<'_>> {
    golden.lines().map(|line| {
        let (who, said) = line.split_at(2);
        match who {
            "> " => Entry::FromAtlas(said),
            "< " => Entry::FromAgent(expanded(said)),
            "= " => Entry::Reading(value(said)),
            _ => panic!("a golden's line starts with `> `, `< ` or `= `: {line}"),
        }
    })
}

/// `{{x*3}}` is `xxx`.
fn expanded(line: &str) -> String {
    let Some((before, rest)) = line.split_once("{{") else {
        return line.to_string();
    };
    let Some((run, after)) = rest.split_once("}}") else {
        return line.to_string();
    };
    let (letter, count) = run.split_once('*').expect("a letter and a count");
    let count = count.parse().expect("a count");
    format!("{before}{}{after}", letter.repeat(count))
}

pub fn value(json: &str) -> Value {
    serde_json::from_str(&whole_characters::in_json_text(
        json.trim_matches('\u{feff}'),
    ))
    .expect("JSON")
}
