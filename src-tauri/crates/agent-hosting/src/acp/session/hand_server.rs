//! The hand as an agent gets it over ACP: a server named in the requests that open a conversation, and a
//! turn for each prompt the page sends with a limit. This file goes when ACP goes.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use agent_setup::launch::settings_file::{self, Unreadable};
use agent_talk::TurnLimit;
use atlas_contract::wire;
use machine_calls::process_key::ProcessKey;
use serde::Deserialize;
use serde_json::{Value, json};
use turn_door::{
    AllowedCall, AskedBy, ConversationKey, HandFor, HandOver, Reach, Road, ToolCall, Turn,
};
use uuid::Uuid;

use super::requests::RequestId;

/// The one agent that takes it so far.
const CLAUDE: &str = "claude-acp";
/// The request by which an agent asks before a call.
const ASKS_THE_PERSON: &str = "session/request_permission";
/// Where a repository names servers for whoever works in it or below it.
const PROJECT_SERVERS: &str = ".mcp.json";

/// What the page knows of a prompt and its line does not say.
#[wire(input)]
#[derive(Debug, Clone, Copy)]
pub struct HandTurn {
    limit: TurnLimit,
    by: RequestAuthor,
}

/// Who wrote a request.
#[wire(input)]
#[derive(Debug, Clone, Copy)]
pub enum RequestAuthor {
    Person,
    /// Atlas, for a press of theirs.
    App,
}

impl From<RequestAuthor> for AskedBy {
    fn from(author: RequestAuthor) -> Self {
        match author {
            RequestAuthor::Person => Self::Person,
            RequestAuthor::App => Self::App,
        }
    }
}

/// The hand of one agent process, for as long as that runs.
pub(super) struct HandServer {
    hand: HandOver,
    open: Mutex<Option<OpenTurn>>,
}

/// The turn the door has, by the prompt it answers.
struct OpenTurn {
    prompt: RequestId,
    may: Reach,
    /// What the agent asked of its calls in this turn, until each is answered.
    asked: HashMap<RequestId, Asked>,
}

/// A call the agent asked the person of, and the answers that allow it.
struct Asked {
    call: AllowedCall,
    allows: Vec<String>,
}

/// What the judge needs to know of it.
#[derive(Debug, Clone, Copy)]
pub(in crate::acp) struct HandNow {
    pub(in crate::acp) server: &'static str,
    /// Its open turn only reads.
    pub(in crate::acp) only_looks: bool,
}

impl HandServer {
    /// `None` for an agent that cannot take it, or where another server has its name: the agent would not
    /// tell the two apart, and Atlas judges a call by that name.
    pub(super) fn for_agent(
        runtime_id: &str,
        folder: &Path,
        hand_for: Option<&HandFor>,
    ) -> Option<Self> {
        let hand = hand_for.filter(|_| runtime_id == CLAUDE)?()?;
        if let Some(file) = file_naming(hand.name, folder) {
            log::warn!(
                "no hand for this conversation: {} names a server {}, or cannot be read",
                file.display(),
                hand.name
            );
            return None;
        }
        Some(Self {
            hand,
            open: Mutex::default(),
        })
    }

    fn open(&self) -> MutexGuard<'_, Option<OpenTurn>> {
        self.open.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(super) fn belongs_to(&self, agent: ProcessKey) {
        self.hand.door.belongs_to(agent);
    }

    /// `opening`, the request that opens a conversation, with this server alone under its name.
    pub(super) fn told_in(&self, opening: &str) -> Result<String, String> {
        let unreadable = || "opening-unreadable".to_string();
        let mut request: Value = serde_json::from_str(opening).map_err(|_| unreadable())?;
        let params = request.get_mut("params").and_then(Value::as_object_mut);
        let servers = params
            .ok_or_else(unreadable)?
            .entry("mcpServers")
            .or_insert_with(|| json!([]));
        let servers = servers.as_array_mut().ok_or_else(unreadable)?;
        servers.retain(|server| server.get("name") != Some(&json!(self.hand.name)));
        servers.push(self.hand.entry.clone());
        Ok(request.to_string())
    }

    /// Before the prompt is written. One the page said nothing of opens no turn, and ends the one before
    /// it all the same.
    pub(super) fn prompted(&self, prompt: &RequestId, line: &str, turn: Option<HandTurn>) {
        let mut open = self.open();
        *open = None;
        let Some((id, HandTurn { limit, by })) = conversation_of(line).zip(turn) else {
            self.hand.door.turn_over();
            return;
        };
        let may = Reach::from(limit);
        self.hand.door.turn_begins(Turn {
            of: ConversationKey {
                road: Road::Chat,
                id,
            },
            id: Uuid::new_v4(),
            by: by.into(),
            may,
        });
        let prompt = prompt.clone();
        *open = Some(OpenTurn {
            prompt,
            may,
            asked: HashMap::new(),
        });
    }

    /// The agent asks for an allow: of one of this server's calls, that is kept for the answer.
    pub(super) fn asked(&self, id: &RequestId, line: &str) {
        let mut open = self.open();
        if let (Some(open), Some(asked)) = (&mut *open, asked_in(line, self.hand.name)) {
            open.asked.insert(id.clone(), asked);
        }
    }

    /// Before the answer is written, so an allow is at the door before its call.
    pub(super) fn answered(&self, id: &RequestId, line: &str) {
        let asked = self.open().as_mut().and_then(|open| open.asked.remove(id));
        if let Some(Asked { call, allows }) = asked
            && picked_in(line).is_some_and(|option| allows.contains(&option))
        {
            self.hand.door.allow_once(call);
        }
    }

    /// Answered, or never written. The late answer to an earlier prompt ends no later turn.
    pub(super) fn settled(&self, prompt: &RequestId) {
        let mut open = self.open();
        if open.take_if(|open| open.prompt == *prompt).is_some() {
            self.hand.door.turn_over();
        }
    }

    /// Stop, or nobody is left who could press it.
    pub(super) fn stopped(&self) {
        *self.open() = None;
        self.hand.door.turn_over();
    }

    pub(super) fn now(&self) -> HandNow {
        HandNow {
            server: self.hand.name,
            only_looks: matches!(&*self.open(), Some(open) if open.may == Reach::Look),
        }
    }
}

/// The agent's own id of the conversation a prompt goes to.
fn conversation_of(line: &str) -> Option<Uuid> {
    #[derive(Deserialize)]
    struct Prompt {
        params: Params,
    }
    #[derive(Deserialize)]
    struct Params {
        #[serde(rename = "sessionId")]
        session: Uuid,
    }
    let prompt: Prompt = serde_json::from_str(line).ok()?;
    Some(prompt.params.session)
}

/// The question of a call of `server`, as `claude-agent-acp` 0.119.2 asks it: with the number, the tool and
/// the arguments the call then comes with.
fn asked_in(line: &str, server: &str) -> Option<Asked> {
    #[derive(Deserialize)]
    struct Question {
        method: String,
        params: Params,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Params {
        tool_call: Card,
        options: Vec<Choice>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Card {
        tool_call_id: String,
        name: String,
        raw_input: Value,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Choice {
        option_id: String,
        kind: String,
    }
    let question: Question = serde_json::from_str(line).ok()?;
    let Params { tool_call, options } = question.params;
    let own = tool_call.name.strip_prefix("mcp__")?;
    let tool = own.strip_prefix(server)?.strip_prefix("__")?;
    let allows = options.into_iter().filter(|one| one.kind == "allow_once");
    (question.method == ASKS_THE_PERSON).then(|| Asked {
        call: AllowedCall {
            id: tool_call.tool_call_id,
            call: ToolCall {
                name: tool.to_owned(),
                arguments: tool_call.raw_input,
            },
        },
        allows: allows.map(|one| one.option_id).collect(),
    })
}

/// The option an answer picks.
fn picked_in(line: &str) -> Option<String> {
    let answer: Value = serde_json::from_str(line).ok()?;
    let option = answer.pointer("/result/outcome/optionId")?;
    option.as_str().map(str::to_owned)
}

/// The first file, from `folder` up, that names a server `name`. One that cannot be read may.
fn file_naming(name: &str, folder: &Path) -> Option<std::path::PathBuf> {
    let mut files = folder.ancestors().map(|above| above.join(PROJECT_SERVERS));
    files.find(|file| match settings_file::read(file) {
        Ok(None) => false,
        Ok(Some(text)) => serde_json::from_slice::<Value>(&text).map_or(true, |file| {
            file.get("mcpServers")
                .is_some_and(|servers| servers.get(name).is_some())
        }),
        Err(Unreadable) => true,
    })
}

#[cfg(test)]
#[path = "hand_server_tests.rs"]
pub(in crate::acp) mod tests;
