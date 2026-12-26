//! Every recording of `tests/goldens/`, driven through a conversation as the page's was: each
//! question is a card, answered as recorded, and every write asks, except where a person answers with a
//! lasting allow, which is not to be had then. `page-rows.txt` is what
//! `useAcpSession` showed and sent for the same lines on 2026-12-25.

use std::collections::HashMap;
use std::fmt::Write as _;

use super::super::cards::AskState;
use super::programs::{claude, claude_opens_in, codex, opens_in, scripted};
use super::script::{Load, Said, Script};
use super::*;
use agent_protocol::test_goldens::all_goldens;

const PAGE: &str = include_str!("page-rows.txt");

/// Where a conversation shows or sends something else than the page: the page's line, and ours.
const DIFFERENCES: &[(&str, &str, &str)] = &[
    // A call that nothing more will be told of is interrupted, and never left as if it ran.
    (
        "claude-history",
        r#"["toolu_3","pending""#,
        r#"["toolu_3","interrupted""#,
    ),
    (
        "turn-cancelled",
        r#"["write-architecture","pending""#,
        r#"["write-architecture","interrupted""#,
    ),
    (
        KILLED_CLAUDE,
        r#"["tool-2","pending""#,
        r#"["tool-2","interrupted""#,
    ),
    (
        LOADED_CLAUDE,
        r#"["tool-2","pending""#,
        r#"["tool-2","interrupted""#,
    ),
    (
        LATE_ALLOW,
        r#"["tool-1","in_progress""#,
        r#"["tool-1","interrupted""#,
    ),
    (
        CANCELLED,
        r#"["tool-1","in_progress""#,
        r#"["tool-1","interrupted""#,
    ),
    (
        UNANSWERED,
        r#"["tool-1","in_progress""#,
        r#"["tool-1","interrupted""#,
    ),
    (
        UNANSWERED,
        r#"["tool-3","in_progress""#,
        r#"["tool-3","interrupted""#,
    ),
    (
        ON_THE_HEELS,
        r#"["tool-1","in_progress""#,
        r#"["tool-1","interrupted""#,
    ),
    (
        KILLED_CODEX,
        r#"["tool-1","in_progress""#,
        r#"["tool-1","interrupted""#,
    ),
    // The program says failed of a call its stop interrupted.
    (
        WITHDRAWN,
        r#"["tool-6","failed""#,
        r#"["tool-6","cancelled""#,
    ),
    // Nothing is written to a program that is gone.
    (KILLED_CLAUDE, "\nsent answer 1 reject", ""),
    (KILLED_CODEX, "\nsent answer 0 cancel", ""),
    // A card does not wait behind another one, so the recorded answer finds it.
    (
        ALLOWED_FOR_GOOD,
        "sent answer 3 reject",
        "sent answer 3 reject\nsent answer 5 reject",
    ),
    // A question without an option is refused at once, and not when some later turn ends.
    (
        "odd-shapes",
        "agent \"after a mark\"",
        "notice [\"auto-refused\",\"one.txt\"]\nnotice [\"auto-refused\",\"one.txt\"]\nagent \"after a mark\"",
    ),
    // The page's judge refuses a write of the map with no turn open. Here a person allowed it.
    (
        "permission-correlated",
        "sent answer 81 reject",
        "sent answer 81 allow",
    ),
];

const ALLOWED_FOR_GOOD: &str = "permission-answers";
const KILLED_CLAUDE: &str = "programs/claude-agent-acp-0.119.2/killed-with-a-card-open";
const LOADED_CLAUDE: &str = "programs/claude-agent-acp-0.119.2/loaded-after-the-kill";
const WITHDRAWN: &str =
    "programs/claude-agent-acp-0.119.2/cancel-withdraws-a-background-agents-card";
const LATE_ALLOW: &str = "programs/codex-acp-2.18.0/allow-sent-after-cancel";
const CANCELLED: &str = "programs/codex-acp-2.18.0/cancel-and-card-answered-cancelled";
const UNANSWERED: &str = "programs/codex-acp-2.18.0/cancel-and-card-not-answered";
const ON_THE_HEELS: &str = "programs/codex-acp-2.18.0/cancel-on-the-heels-of-allow";
const KILLED_CODEX: &str = "programs/codex-acp-2.18.0/killed-with-a-card-open";

/// Keeps every point someone could have attached at.
struct Replay {
    chat: Chat,
    session: String,
    late: Vec<(usize, View)>,
    judged: usize,
}

impl Replay {
    fn of(name: &str, script: &Script) -> Self {
        let is_codex = name.contains("codex");
        let is_scripted = name.starts_with("turn-") || name == "permission-correlated";
        let mut chat = Chat::new(match (is_codex, is_scripted) {
            (true, _) => codex(),
            (false, true) => scripted(),
            (false, false) => claude(),
        });
        let mut opens_as = if is_codex {
            opens_in("read-only", &["read-only", "workspace-write"])
        } else {
            claude_opens_in("default")
        };
        opens_as["sessionId"] = json!(script.session);
        chat.opens_as = script.opens_as.clone().unwrap_or(opens_as);
        let session = SessionId::new(script.session.as_str());
        let resume = script
            .load
            .as_ref()
            .map_or(Resume::New, |_| Resume::Session(session));
        let asking = if name == ALLOWED_FOR_GOOD {
            Asking::ByTheRule
        } else {
            Asking::EveryWrite
        };
        chat.begin(beginning(resume, asking));
        let mut replay = Self {
            chat,
            session: script.session.clone(),
            late: Vec::new(),
            judged: 0,
        };
        if let Some(Load { told, answer }) = &script.load {
            for line in told {
                replay.chat.hear_line(line);
            }
            let mut answer = answer.clone();
            answer["id"] = replay.chat.call_of("session/load");
            replay.chat.hear(answer);
        }
        replay.goes_on();
        replay
    }

    /// Leaves every question to a person, and has the program take each mode it is asked into.
    fn goes_on(&mut self) {
        loop {
            let asked = self.chat.effects.iter().filter_map(|effect| match effect {
                Effect::Judge(asked) => Some(asked.id),
                _ => None,
            });
            let asked: Vec<AskId> = asked.skip(self.judged).collect();
            self.judged += asked.len();
            for id in asked {
                self.chat
                    .judges(id, Ruling::AskPerson(AskBecause::Permission));
            }
            if self.chat.has_open("session/new") {
                let opened = self.chat.opens_as.clone();
                self.chat.answers("session/new", opened);
            } else if self.chat.has_open("session/set_mode") {
                let told = json!({
                    "sessionUpdate": "config_option_update",
                    "configOptions": [
                        { "id": "mode", "category": "mode", "currentValue": self.chat.last_mode_asked() },
                    ],
                });
                let session = self.session.clone();
                self.chat.updates_in(&session, told);
                self.chat.answers("session/set_mode", Value::Null);
            } else {
                break;
            }
        }
        self.late
            .push((self.chat.published.len(), self.chat.shown.clone()));
    }

    fn plays(&mut self, rest: &[Said]) {
        // Whether the turn of this recorded prompt was opened here too.
        let mut calls: HashMap<String, bool> = HashMap::new();
        for said in rest {
            match said {
                Said::Atlas(message) => self.atlas_says(message, &mut calls),
                Said::Agent(line) => {
                    let mut message: Value = serde_json::from_str(line).unwrap_or_default();
                    let is_answer = message.get("method").is_none();
                    match calls
                        .remove(&message["id"].to_string())
                        .filter(|_| is_answer)
                    {
                        Some(true) => {
                            message["id"] = self.chat.call_of("session/prompt");
                            self.chat.hear(message);
                        }
                        Some(false) => {}
                        None => self.chat.hear_line(line),
                    }
                }
            }
            self.goes_on();
        }
    }

    fn atlas_says(&mut self, message: &Value, calls: &mut HashMap<String, bool>) {
        let key = message["id"].to_string();
        match message["method"].as_str() {
            Some("session/prompt") => {
                let blocks = message["params"]["prompt"]
                    .as_array()
                    .expect("blocks")
                    .iter();
                let text: String = blocks.filter_map(|block| block["text"].as_str()).collect();
                let turn = self.chat.conversation.prompt(request(&text));
                if let Ok(turn) = turn {
                    self.chat.conversation.turn_prepared(turn, self.chat.now);
                }
                self.chat.take();
                calls.insert(key, turn.is_ok());
            }
            Some("session/cancel") => drop(self.chat.stops()),
            Some(_) => drop(calls.insert(key, false)),
            None => {
                let option = message["result"]["outcome"]["optionId"].as_str();
                let cards = &self.chat.view().cards;
                let card = cards.iter().find(|card| {
                    let asked = self.chat.conversation.asks.state(card.id);
                    let Some(AskState::Open { question, .. }) = asked else {
                        return false;
                    };
                    serde_json::to_value(&question.id).is_ok_and(|id| id == message["id"])
                });
                if let (Some(option), Some(card)) = (option, card.map(|card| card.id)) {
                    assert_eq!(self.chat.answers_card(card, option), Answered::Taken);
                }
            }
        }
    }

    /// In the words of `page-rows.txt`.
    fn dump(&self) -> Vec<String> {
        let mut dump = vec![status(&self.chat.view().phase).to_string()];
        for row in &self.chat.view().rows {
            dump.push(match &row.body {
                RowBody::Person { request } => format!("user {}", json!(request.text)),
                RowBody::Agent { text } => format!("agent {}", json!(text)),
                RowBody::Thought { text } => format!("thought {}", json!(text)),
                RowBody::Call { call } => format!("tool {}", call_told(call)),
                RowBody::Remark { remark } => format!("notice {}", json!(remark_told(remark))),
            });
        }
        let sent = self.chat.wrote.iter();
        for line in sent.filter(|line| *line == "session/cancel" || line.starts_with("answer")) {
            dump.push(format!("sent {line}"));
        }
        dump
    }
}

fn status(phase: &Phase) -> &'static str {
    match phase {
        Phase::AtRest
        | Phase::Broken {
            trouble: Trouble::ProgramEnded,
        } => "exited",
        Phase::Starting => "starting",
        Phase::Ready => "ready",
        Phase::Working { .. } => "thinking",
        Phase::Failed { .. } | Phase::Broken { .. } => "error",
    }
}

fn call_told(call: &CallRow) -> Value {
    let state = match &call.state {
        CallState::Pending => "pending",
        CallState::InProgress => "in_progress",
        CallState::Completed => "completed",
        CallState::Failed | CallState::Refused => "failed",
        CallState::Cancelled => "cancelled",
        CallState::Interrupted => "interrupted",
        CallState::Other { word } => word,
    };
    let id = call.call.as_ref().map_or("", |id| id.as_str());
    json!([
        id,
        state,
        call.title,
        call.kind,
        call.told == Told::InHistory
    ])
}

fn remark_told(remark: &Remark) -> (&'static str, Option<&str>) {
    let of = |subject: &'static str| (subject, Some("one.txt"));
    match remark {
        Remark::QuestionWithdrawn { .. } => of("question-withdrawn"),
        Remark::StoppedAfterAllow { .. } => of("stopped-after-allow"),
        Remark::UnstatedChange => ("unstated-change", None),
        Remark::EndedEarly {
            how: EndedEarly::Stopped,
        } => ("turn-stopped", None),
        Remark::EndedEarly {
            how: EndedEarly::StoppedBeforeAnswer,
        } => ("turn-stopped-before-answer", None),
        Remark::EndedEarly {
            how: EndedEarly::Failed,
        } => ("turn-failed", None),
        Remark::EndedEarly {
            how: EndedEarly::OnRefusal,
        } => ("turn-ended-on-refusal", None),
        Remark::ModeSetBack { .. } => ("mode-set-back", None),
        Remark::ModeNotSetBack { .. } => ("mode-not-set-back", None),
        Remark::ModeMoved {
            into: MovedInto::Asking,
            ..
        } => ("mode-moved-asking", None),
        Remark::RefusedByRule { .. } => of("auto-refused"),
        remark => panic!("the page showed none of these: {remark:?}"),
    }
}

/// The judge names what a question is about, and here a test judges. Half a letter is none in Rust.
fn as_told_here(line: &str) -> String {
    let named = ["after.txt", "three.txt", "Edit files"];
    let is_of_a_question = line.starts_with("notice [");
    let line = line.replace(r"\ud83d", "\u{fffd}");
    let as_here =
        |line: String, name: &str| line.replace(&format!(",\"{name}\"]"), ",\"one.txt\"]");
    if is_of_a_question {
        named.into_iter().fold(line, as_here)
    } else {
        line
    }
}

fn page_showed(name: &str) -> Vec<String> {
    let from = format!("== {name}\n");
    let (_, section) = PAGE.split_once(&from).expect("a section");
    let lines = section.lines().take_while(|line| !line.starts_with("== "));
    lines.map(as_told_here).collect()
}

/// SPIKE. Every recording again, said in the words of [`crate::talk::said`]: the fold that knows no wire
/// draws the same rows, cards and standing, also with each word said twice.
#[test]
fn every_recording_says_the_same_in_words_of_our_own() {
    use crate::talk::from_protocol::{CAN, ProtocolRunner, key};
    use crate::talk::{Body, Page, Said, Shown, Standing as Stands, Talk};
    let (mut recordings, mut changes, mut said_in_all, mut cuts) = (0, 0, 0, 0);
    let mut told = String::new();
    for (name, golden) in all_goldens() {
        let script = Script::read(golden);
        let mut replay = Replay::of(name, &script);
        replay.plays(&script.rest);
        if name.contains("killed") {
            replay.chat.ends(ProgramEnd::ByItself);
        }
        recordings += 1;
        for twice in [false, true] {
            let (mut runner, mut talk) = (ProtocolRunner::default(), Talk::new(CAN));
            let mut view = View::default();
            // Someone attaches after every word, and follows from there.
            let (mut late, mut shown): (Vec<(usize, Page)>, Vec<Shown>) = (Vec::new(), Vec::new());
            let mut published = replay.chat.published.iter().peekable();
            while let Some(change) = published.next() {
                view.take(change);
                let mut words: Vec<Said> = Vec::new();
                runner.hear(change, &mut words);
                changes += usize::from(!twice);
                said_in_all += if twice { 0 } else { words.len() };
                for said in words {
                    if twice {
                        let again = match &said {
                            Said::Words {
                                of,
                                turn,
                                voice,
                                part,
                                text,
                            } => Some(Said::Words {
                                of: of.clone(),
                                turn: turn.clone(),
                                voice: *voice,
                                part: *part,
                                text: text.clone(),
                            }),
                            Said::Call { of, now } => Some(Said::Call {
                                of: of.clone(),
                                now: now.clone(),
                            }),
                            Said::Person { of, text, to } => Some(Said::Person {
                                of: of.clone(),
                                text: text.clone(),
                                to: *to,
                            }),
                            Said::Remark { of, says } => Some(Said::Remark {
                                of: of.clone(),
                                says: says.clone(),
                            }),
                            _ => None,
                        };
                        if let Some(again) = again {
                            talk.hear(again, replay.chat.now);
                        }
                    }
                    talk.hear(said, replay.chat.now);
                    shown.extend(std::iter::from_fn(|| talk.next_shown()));
                    late.push((shown.len(), talk.page().clone()));
                }
                // Of a program that ended it says so first, and then of each call.
                let is_still_told = matches!(published.peek(), Some(Change::Row { change: RowChange::Call { patch, .. } })
                    if patch.state == Some(CallState::Interrupted));
                if is_still_told {
                    continue;
                }
                let theirs: Vec<String> = view
                    .rows
                    .iter()
                    .map(|row| {
                        format!(
                            "{:?} {}",
                            key(row.id),
                            match &row.body {
                                RowBody::Person { request } => format!("person {}", request.text),
                                RowBody::Agent { text } => format!("agent {text}"),
                                RowBody::Thought { text } => format!("thought {text}"),
                                RowBody::Call { call } => format!(
                                    "call {} {:?} {:?} {:?} {:?} {:?}",
                                    call.title,
                                    call.kind,
                                    call.state,
                                    call.input,
                                    call.files,
                                    call.output
                                ),
                                RowBody::Remark { remark } => format!("remark {remark:?}"),
                            }
                        )
                    })
                    .collect();
                let page = talk.page();
                let ours: Vec<String> = page
                    .lines
                    .iter()
                    .map(|line| {
                        format!(
                            "{:?} {}",
                            line.of,
                            match &line.body {
                                Body::Person { text, .. } => format!("person {text}"),
                                Body::Words {
                                    voice: crate::talk::Voice::Agent,
                                    text,
                                    ..
                                } => format!("agent {text}"),
                                Body::Words { text, .. } => format!("thought {text}"),
                                Body::Call(call) => format!(
                                    "call {} {:?} {:?} {:?} {:?} {:?}",
                                    call.title,
                                    call.kind,
                                    call.state,
                                    call.input,
                                    call.files,
                                    call.output
                                ),
                                Body::Remark(remark) => format!("remark {remark:?}"),
                                Body::NotHeard => "not heard".to_string(),
                            }
                        )
                    })
                    .collect();
                let stands = match (&view.phase, view.cards.is_empty()) {
                    (Phase::Starting, _) => continue,
                    (Phase::AtRest | Phase::Broken { .. }, _) => {
                        matches!(page.stands, Stands::Gone(_) | Stands::NotOpen)
                    }
                    (_, false) => page.stands == Stands::WaitsForPerson,
                    (Phase::Ready | Phase::Failed { .. }, true) => {
                        matches!(page.stands, Stands::Rests(_))
                    }
                    (Phase::Working { .. }, true) => page.stands == Stands::Works,
                };
                if ours != theirs || view.cards.len() != page.cards.len() || !stands {
                    writeln!(told, "== {name} twice {twice} after {change:?}\n theirs {theirs:#?}\n ours {ours:#?}\n {:?} {:?} cards {} {}", view.phase, page.stands, view.cards.len(), page.cards.len()).expect("a string");
                    break;
                }
            }
            for (from, mut late) in late {
                shown[from..].iter().for_each(|shown| late.take(shown));
                assert_eq!(&late, talk.page(), "{name}");
                cuts += 1;
            }
        }
    }
    println!(
        "{recordings} recordings, {changes} changes of the conversation, {said_in_all} words of the vocabulary, {cuts} places to attach at"
    );
    assert!(told.is_empty(), "{told}");
}

#[test]
fn every_recording_shows_and_sends_what_the_page_did() {
    let mut told = String::new();
    let mut unused: Vec<_> = DIFFERENCES.to_vec();
    for (name, golden) in all_goldens() {
        let script = Script::read(golden);
        let mut replay = Replay::of(name, &script);
        replay.plays(&script.rest);
        if name.contains("killed") {
            replay.chat.ends(ProgramEnd::ByItself);
        }
        let mut page = page_showed(name).join("\n");
        unused.retain(|(recording, theirs, ours)| {
            let is_here = *recording == name && page.contains(theirs);
            if is_here {
                page = page.replacen(theirs, ours, 1);
            }
            !is_here
        });
        let ours = replay.dump().join("\n");
        if ours != page {
            writeln!(told, "== {name}\n-- page\n{page}\n-- ours\n{ours}").expect("a string");
        }
        for (from, mut late) in replay.late {
            for change in &replay.chat.published[from..] {
                late.take(change);
            }
            assert_eq!(late, replay.chat.shown, "{name}");
        }
    }
    assert!(told.is_empty(), "{told}");
    assert!(unused.is_empty(), "{unused:?}");
}
