//! What Atlas says of a call of a panel's agent before it goes, and what it keeps of a turn so that it can be
//! undone.

use std::path::Path;
use std::time::SystemTime;

use agent_talk::{PersonsWords, TurnLimit, WhyHeldBack, WhyNoUndo, WriteNote};
use terminal_host::{CallToJudge, Goes, Judged, JudgesCalls, KeepsTurns};
use turn_judge::{OpenedFolders, TalkCall, TalkRuling};
use uuid::Uuid;

use crate::claude_calls::{asks, does, server_from, text_after, written_file};
use crate::organization::agent_write::{AgentWrite, judge_agent_write};
use crate::turn_keeper::{OPEN_ELSEWHERE, TurnKeeper};

use super::operations::{TalkOpenInput, TalkRun};

pub(super) struct JudgeOfPanel {
    opened: OpenedFolders,
    atlas_server: Option<String>,
    /// The folder whose notes the run works on. `None` for a fix, whose folder is thrown away or taken whole.
    notes: Option<NotesOf>,
}

struct NotesOf {
    folder: String,
    conversation: Uuid,
}

impl JudgeOfPanel {
    /// `None` for a run that has no tool.
    pub(super) fn of(
        asked: &TalkOpenInput,
        code: Option<&str>,
        atlas_server: Option<&str>,
        conversation: Uuid,
    ) -> Option<Self> {
        let folder = asked.folder.as_named();
        let notes = match asked.run {
            TalkRun::WithoutTools {} => return None,
            TalkRun::OnAFix { .. } => None,
            TalkRun::InTheFolder {} => Some(NotesOf {
                folder: folder.to_owned(),
                conversation,
            }),
        };
        Some(Self {
            opened: OpenedFolders::new(folder, code),
            atlas_server: atlas_server.map(str::to_owned),
            notes,
        })
    }

    /// Of a write to a document in which only the person writes some words.
    fn guards(&self, call: &CallToJudge<'_>) -> Guarded {
        let (Some(notes), Some(file)) = (&self.notes, written_file(call.tool, call.input)) else {
            return Guarded::default();
        };
        let file = Path::new(call.folder.unwrap_or(&notes.folder)).join(file);
        let after = |now: Option<&str>| text_after(call.tool, call.input, now);
        match judge_agent_write(&notes.folder, &file, after) {
            Ok(AgentWrite::OfAnotherPlace) => Guarded::default(),
            // Where nobody can tell what becomes of the person's words, the person decides.
            Ok(AgentWrite::NotTold { .. }) | Err(_) => Guarded {
                goes: Some(Goes::OnlyAsked),
                notes: Vec::new(),
            },
            Ok(AgentWrite::Judged { file, judgement }) => {
                let changed = judgement
                    .refused
                    .iter()
                    .find_map(|one| words_of(&one.code))
                    .map(|words| Goes::No(WhyHeldBack::PersonsWords { file, words }));
                let found = judgement.refused.into_iter().chain(judgement.set_aside);
                let notes = found.map(|one| WriteNote {
                    place: one.location,
                    code: one.code,
                    detail: one.detail,
                });
                Guarded {
                    goes: changed,
                    notes: notes.collect(),
                }
            }
        }
    }
}

#[derive(Default)]
struct Guarded {
    /// `None` where the words of the person stay as they are.
    goes: Option<Goes>,
    notes: Vec<WriteNote>,
}

fn words_of(code: &str) -> Option<PersonsWords> {
    match code {
        "ruling-changed" => Some(PersonsWords::Ruling),
        "reading-changed" => Some(PersonsWords::Reading),
        "mine-changed" => Some(PersonsWords::Mine),
        _ => None,
    }
}

impl JudgesCalls for JudgeOfPanel {
    fn judge(&self, call: &CallToJudge<'_>, limit: TurnLimit) -> Judged {
        let of_it = TalkCall {
            tool: call.tool,
            does: does(call.tool, call.input, call.mode),
            arguments: call.input,
            atlas_server: self.atlas_server.as_deref(),
            server_from: server_from(call.server_from),
            asking: asks(call.mode),
        };
        let may_write = of_it.may_write();
        let goes = match of_it.ruling(limit, &self.opened) {
            TalkRuling::LeftToTheAgent => Goes::AsClaudeCodeFinds,
            TalkRuling::Goes => Goes::Unasked,
            TalkRuling::Asks => Goes::OnlyAsked,
            TalkRuling::HeldBack(why) => {
                return Judged {
                    goes: Goes::No(why),
                    notes: Vec::new(),
                    may_write: false,
                };
            }
        };
        let guarded = self.guards(call);
        Judged {
            goes: guarded.goes.unwrap_or(goes),
            notes: guarded.notes,
            may_write,
        }
    }

    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>> {
        let notes = self.notes.as_ref()?;
        let keeper = TurnKeeper::new(notes.folder.clone(), notes.conversation.to_string());
        Some(Box::new(Keeps(keeper)))
    }
}

struct Keeps(TurnKeeper);

impl KeepsTurns for Keeps {
    fn begin(&mut self) -> Result<String, WhyNoUndo> {
        self.0.begin().map_err(|why| {
            if why == OPEN_ELSEWHERE {
                return WhyNoUndo::OtherConversation;
            }
            log::warn!("no undo of an agent's turn: {why}");
            WhyNoUndo::NoCopy
        })
    }

    fn before_a_write(&mut self, call: &str) {
        self.0.before_a_write(call);
    }

    fn writes_since(&mut self, call: &str, since: SystemTime) {
        self.0.writes_since(call, since);
    }

    fn before_it_is_let_go(&mut self) {
        self.0.before_it_is_let_go();
    }

    fn ended(&mut self, call: &str) {
        self.0.ended(call);
    }

    fn end(&mut self) {
        self.0.end();
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "panel_judge_tests.rs"]
mod tests;
