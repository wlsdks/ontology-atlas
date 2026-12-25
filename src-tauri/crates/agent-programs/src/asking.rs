//! A permission question of any program, in the one shape a judge is asked with.

use agent_protocol::{Json, OptionId, OptionKind, ToolCallId, ToolKind};
use serde_json::{Map, Value, json};

/// What a question asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AskedFor {
    Stated(Box<Stated>),
    /// The call or its arguments are stated in a shape nobody can read, so only a person may allow it.
    Unreadable,
}

/// The question is about a call its program should have told of before, and nobody did: it says nothing
/// of what it would do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NobodyTold;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stated {
    pub tool: Option<Tool>,
    pub kind: Option<ToolKind>,
    pub arguments: Map<String, Value>,
    /// The first path the arguments name.
    pub path: Option<String>,
    /// The files an edit lists beside its arguments, each once. What a command or a read lists is no
    /// file it changes.
    pub listed: Vec<String>,
    /// The call the question was tied to, which was told before it.
    pub of_call: Option<ToolCallId>,
    /// The tool server that asks the person through its program; `None` when the program asks.
    pub asked_by: Option<String>,
    /// Words for a person, never for a rule: a title is relative inside the vault and absolute outside
    /// it, and it may be the command.
    pub title: Option<String>,
    pub options: Vec<Offer>,
}

/// One answer a question offers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Offer {
    pub id: OptionId,
    pub kind: OptionKind,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tool {
    /// A tool of a tool server is `mcp__<server>__<tool>`, whatever its program calls it.
    pub name: String,
    pub named_in: NamedIn,
    /// Its server; `None` for a tool of the program's own, and where the name can be cut in two ways.
    pub server: Option<String>,
}

/// Where a tool's name was read, the surest first.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NamedIn {
    /// Told with the call itself, before the question.
    ToldCall,
    /// The question's own field for it.
    ItsField,
    /// What an option of the question would allow from now on.
    AnOption,
    /// Words that may also be a sentence or the text of a command.
    ATitle,
}

impl NamedIn {
    /// Whether the judge may take the name for the call's own.
    pub const fn is_verified(self) -> bool {
        matches!(self, Self::ToldCall)
    }
}

/// A call of a tool server as the program told it before it asked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerCall {
    pub server: String,
    pub tool: String,
    pub arguments: Json,
}

/// How every rule names a tool of a tool server.
pub(crate) const OF_A_SERVER: &str = "mcp__";
const BETWEEN: &str = "__";

impl Tool {
    pub(crate) fn told(call: &ServerCall) -> Self {
        let ServerCall { server, tool, .. } = call;
        Self {
            name: format!("{OF_A_SERVER}{server}{BETWEEN}{tool}"),
            named_in: NamedIn::ToldCall,
            server: Some(server.clone()),
        }
    }

    pub(crate) fn named(name: String, named_in: NamedIn) -> Self {
        let whole = name.strip_prefix(OF_A_SERVER);
        let parts = whole.and_then(|whole| whole.split_once(BETWEEN));
        let server = parts
            .filter(|(server, tool)| {
                !server.is_empty() && !tool.is_empty() && !tool.contains(BETWEEN)
            })
            .map(|(server, _)| server.to_string());
        Self {
            name,
            named_in,
            server,
        }
    }
}

impl Stated {
    /// All of it as one text, for the hash that binds an answer to what was asked.
    pub fn shown(&self) -> String {
        let options = self.options.iter();
        let options: Vec<_> = options
            .map(|offer| [offer.id.as_str(), offer.kind.as_str()])
            .collect();
        json!({
            "tool": self.tool.as_ref().map(|tool| &tool.name),
            "kind": self.kind.as_ref().map(ToolKind::as_str),
            "arguments": self.arguments,
            "listed": self.listed,
            "ofCall": self.of_call.as_ref().map(ToolCallId::as_str),
            "askedBy": self.asked_by,
            "title": self.title,
            "options": options,
        })
        .to_string()
    }
}
