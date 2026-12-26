//! The hand as an agent gets it over ACP: a server named in the requests that open a conversation, and a
//! turn for each prompt the page sends with a limit. This file goes when ACP goes.

use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use agent_setup::launch::settings_file::{self, Unreadable};
use agent_talk::TurnLimit;
use atlas_contract::wire;
use machine_calls::process_key::ProcessKey;
use serde::Deserialize;
use serde_json::{Value, json};
use turn_door::{AskedBy, ConversationKey, HandFor, HandOver, Reach, Road, Turn};
use uuid::Uuid;

use super::requests::RequestId;

/// The one agent that takes it so far.
const CLAUDE: &str = "claude-acp";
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
        *open = Some(OpenTurn { prompt, may });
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
