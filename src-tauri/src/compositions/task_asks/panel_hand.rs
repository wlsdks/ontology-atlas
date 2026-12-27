//! The hand of a panel's run: whether the agent gets it, and what its door hears of the turns and of the
//! calls that the person lets go.

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use agent_talk::{TurnLimit, WhyHeldBack};
use machine_calls::process_key::ProcessKey;
use serde_json::Value;
use terminal_host::{CallLetGo, CallToJudge, Goes, OfATurn};
use turn_door::{AllowedCall, ConversationKey, OpenDoor, Reach, Road, ToolCall, Turn};
use turn_judge::ServerFrom;
use uuid::Uuid;

use super::operations::{TalkOpenInput, TalkProgram, TalkRun};
use super::panel_run::{OfOpening, OfTheApp, PlaceOfRun};
use crate::mac_hand::{HandTool, SERVER};

/// The hand of one run, for as long as its agent runs.
pub(super) struct PanelHand {
    of: ConversationKey,
    now: Mutex<Now>,
}

struct Now {
    /// `None` once the agent ended.
    door: Option<OpenDoor>,
    /// What the open turn is held to.
    turn: Option<TurnLimit>,
}

/// What a run has of the hand.
pub(super) enum HandOfRun {
    /// With the entry that the agent is started with.
    Given(PanelHand, Value),
    /// Another server has its name by this file, or the file cannot be read. The person could not tell the two
    /// apart.
    NameTaken(PathBuf),
    None,
}

impl PanelHand {
    pub(super) fn of(
        app: &OfTheApp,
        asked: &TalkOpenInput,
        place: &PlaceOfRun,
        opening: OfOpening<'_>,
    ) -> HandOfRun {
        let is_a_talk_of_claude_code = asked.program == TalkProgram::ClaudeCode
            && matches!(asked.run, TalkRun::InTheFolder {});
        if !asked.may_have_hand || !is_a_talk_of_claude_code {
            return HandOfRun::None;
        }
        let Some(hand) = (app.hand)() else {
            return HandOfRun::None;
        };
        let taken = (app.file_naming)(hand.name, place.folder(), opening.account);
        if let Some(file) = taken {
            log::warn!(
                "no hand for this conversation: {} names a server {}, or cannot be read",
                file.display(),
                hand.name
            );
            return HandOfRun::NameTaken(file);
        }
        let of = ConversationKey {
            road: Road::Chat,
            id: opening.conversation,
        };
        let now = Mutex::new(Now {
            door: Some(hand.door),
            turn: None,
        });
        HandOfRun::Given(Self { of, now }, hand.entry)
    }

    fn now(&self) -> MutexGuard<'_, Now> {
        self.now.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(super) fn belongs_to(&self, agent: ProcessKey) {
        if let Some(door) = &self.now().door {
            door.belongs_to(agent);
        }
    }

    pub(super) fn hears_of_a_turn(&self, what: OfATurn) {
        let mut now = self.now();
        now.turn = match what {
            OfATurn::Begins { limit, .. } => Some(limit),
            OfATurn::IsHeldTo(limit) => now.turn.map(|held| held.max(limit)),
            OfATurn::IsOver | OfATurn::TheRunEnded => None,
        };
        let Some(door) = &now.door else {
            return;
        };
        match what {
            OfATurn::Begins { by, limit } => door.turn_begins(Turn {
                of: self.of,
                id: Uuid::new_v4(),
                by: by.into(),
                may: limit.into(),
            }),
            OfATurn::IsHeldTo(limit) => door.narrows(limit.into()),
            OfATurn::IsOver => door.turn_over(),
            // Closed, it ends its turn.
            OfATurn::TheRunEnded => now.door = None,
        }
    }

    /// Before the agent hears of it, so the allow is at the door before the call.
    pub(super) fn is_let_go(&self, call: &CallLetGo) {
        if let Some(tool) = named_of_the_hand(&call.tool).and_then(HandTool::named) {
            self.lets_in(&call.id, tool, &call.input, Reach::Act);
        }
    }

    fn lets_in(
        &self,
        id: &str,
        tool: HandTool,
        input: &serde_json::Map<String, Value>,
        may: Reach,
    ) {
        if let Some(door) = &self.now().door {
            door.allow_once(AllowedCall {
                id: id.to_owned(),
                call: ToolCall {
                    name: tool.name().to_owned(),
                    arguments: Value::Object(input.clone()),
                },
                may,
            });
        }
    }

    /// `None` for a call of any other server. The hand asks the person for each app itself, so where no limit
    /// holds the agent does not ask beside that.
    pub(super) fn goes(
        &self,
        call: &CallToJudge<'_>,
        server_from: ServerFrom,
        limit: TurnLimit,
    ) -> Option<Goes> {
        let named = named_of_the_hand(call.tool)?;
        let of_the_run = server_from == ServerFrom::TheRun;
        let Some(tool) = HandTool::named(named).filter(|_| of_the_run) else {
            return Some(Goes::No(WhyHeldBack::NotOfAtlas));
        };
        // One left from a stopped turn goes on, and no report tells which message its call belongs to.
        if call.is_of_a_helper {
            return Some(Goes::No(WhyHeldBack::NotForAHelper));
        }
        // The turn may be held to more by now, or be held on to more than what comes next.
        let turn = self.now().turn;
        let limit = turn.map_or(limit, |held| held.max(limit));
        let plans = call.mode == Some("plan");
        let goes = match limit {
            _ if !tool.acts() => Goes::Unasked,
            TurnLimit::ReadsOnly => Goes::No(WhyHeldBack::ReadsOnly),
            TurnLimit::AsksEachWrite => Goes::OnlyAsked,
            // It changes nothing while it plans, and holds itself to that.
            TurnLimit::Follows if plans => Goes::AsTheProgramFinds,
            TurnLimit::Follows => Goes::Unasked,
        };
        if matches!(goes, Goes::Unasked) {
            // Opening an app is an act, which a look in a plan is not.
            let may = if plans { Reach::Look } else { Reach::Act };
            self.lets_in(call.id, tool, call.input, may);
        }
        Some(goes)
    }
}

/// The end of a name of Claude Code's that is of a tool of the hand's server.
fn named_of_the_hand(named: &str) -> Option<&str> {
    let of_a_server = named.strip_prefix("mcp__")?;
    of_a_server.strip_prefix(SERVER)?.strip_prefix("__")
}

#[cfg(all(test, target_os = "macos"))]
#[path = "panel_hand_tests.rs"]
mod tests;
