//! A run of an agent whose rules, tools and servers Atlas names, as a panel opens one. Whoever opens it
//! says what it may do; no line of a shell, no flag and no text of a settings file comes from there but the
//! rules themselves, which are made in Rust as well.

use std::fmt;
use std::path::PathBuf;
use std::sync::Arc;

use agent_talk::program::{
    Attaches, Effort, HoldsBy, Mode, ModelName, RuledWords, Settings, TalkProgram, Tools,
};
use agent_talk::{SessionName, TurnLimit, WrittenBy};
use serde_json::{Map, Value};
use uuid::Uuid;

use crate::hand_over::files_of;
use crate::judging::JudgesCalls;
use crate::sending::{NoMessage, OwnMessage};

/// What a run leaves with where the word is no plain call of the program.
pub(crate) const WRAPPED: u8 = 122;
/// What it leaves with where there is no such program.
pub(crate) const NO_PROGRAM: u8 = 127;

/// Makes the rules of a run, each time for the folder that is the run's own. That one is named as it was made
/// and as it stands once links are followed. `None` where a rule cannot be written.
pub type RulesFor = Arc<dyn Fn(&[PathBuf]) -> Option<Map<String, Value>> + Send + Sync>;

#[derive(Clone)]
pub enum RuledStart {
    /// A conversation that begins under this id.
    Anew(Uuid),
    GoesOn(SessionName),
}

#[derive(Clone)]
pub struct RuledRun {
    pub program: &'static dyn TalkProgram,
    pub start: RuledStart,
    /// What the program is given to answer. It is not empty. `None` where it stops at its input line, for the
    /// person or a later message.
    pub message: Option<String>,
    /// Beside what the program tells its model of itself.
    pub instructions: Option<String>,
    /// What stands in its settings file, which goes over the person's own.
    pub rules: RulesFor,
    /// Beside those of the person's and of the folder's own files.
    pub servers: Servers,
    pub settings: Settings,
    pub tools: Tools,
    pub attaches: Attaches,
    pub mode: Mode,
    /// `None` for the one the person's settings name.
    pub model: Option<ModelName>,
    /// `None` for the one the person's settings name, or the model takes by itself.
    pub effort: Option<Effort>,
    /// The name Atlas's own server has among `servers`.
    pub atlas_server: Option<String>,
    /// What the message is held to beside `rules`, and the id by which it is told of where it is held.
    pub limit: TurnLimit,
    pub message_id: Uuid,
    /// As [`OwnMessage::written_by`](crate::OwnMessage::written_by).
    pub written_by: Option<WrittenBy>,
    /// What all of the conversation is held to beside `rules`.
    pub limit_of_talk: TurnLimit,
    /// Is asked before each call. `None` leaves every call to `rules` and to the program.
    pub judge: Option<Arc<dyn JudgesCalls>>,
}

impl RuledRun {
    pub(crate) fn words<'a>(&'a self, starts: &'a str) -> RuledWords<'a> {
        RuledWords {
            starts,
            mode: self.mode,
            model: self.model.as_ref(),
            effort: self.effort.as_ref(),
            settings: self.settings,
            tools: self.tools,
            limit: self.held_to(),
            attaches: self.attaches,
            atlas_server: self.atlas_server.as_deref(),
            files: files_of(self),
        }
    }

    /// Whether the message is typed into the input line and stands in no call. A limit that the hooks alone hold
    /// waits for them: a run whose hooks are switched off would start on it with nothing to hold it.
    pub(crate) fn is_typed_later(&self) -> bool {
        let is_held_by_hooks = self.held_to() > TurnLimit::Follows
            && self.program.holds_a_limit_by() == HoldsBy::ItsHooks;
        self.message.is_some()
            && (is_held_by_hooks
                || self.begins_on_a_command() && !self.program.runs_a_command_of_its_call())
    }

    /// The message that stands in the call of the program.
    pub(crate) fn message_of_the_call(&self) -> Option<&str> {
        let message = self.message.as_deref();
        message.filter(|_| !self.is_typed_later())
    }

    pub(crate) fn begins_on_a_command(&self) -> bool {
        let message = self.first_message().ok().flatten();
        message.is_some_and(|message| message.is_a_command())
    }

    pub(crate) fn first_message(&self) -> Result<Option<OwnMessage>, NoMessage> {
        let Some(message) = &self.message else {
            return Ok(None);
        };
        let message = OwnMessage::new(self.message_id, message)?;
        Ok(Some(
            message.held_to(self.limit).written_by(self.written_by),
        ))
    }

    fn held_to(&self) -> TurnLimit {
        self.limit.max(self.limit_of_talk)
    }

    /// What the run is called with, where that holds it and not its hooks.
    pub(crate) fn called_with(&self) -> Option<TurnLimit> {
        let by = self.program.holds_a_limit_by();
        (by == HoldsBy::ItsCall).then(|| self.held_to())
    }
}

/// The servers of a run as its program reads them, by their names. A token may stand in it, so it can be
/// printed by nothing.
#[derive(Clone, Default)]
pub struct Servers(pub Map<String, Value>);

/// Never the message, the instructions or a server.
impl fmt::Debug for RuledRun {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self.start {
            RuledStart::Anew(_) => "Ruled(Anew)",
            RuledStart::GoesOn(_) => "Ruled(GoesOn)",
        })
    }
}
