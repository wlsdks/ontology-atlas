//! What an agent program asks before a tool call, read into the one shape a judge and a person see.
//! Programs say it in different places, and only this file knows where.

use std::collections::HashMap;

use serde::Deserialize;

use super::wire::{
    AskedCall, Json, Meta, OptionKind, PermissionRequest, RequestId, SessionId, SessionUpdate,
    ToolCall, ToolCallId, ToolKind, ToolStatus,
};

/// A tool of a tool server, as every rule names it: `mcp__<server>__<tool>`.
const OF_A_SERVER: &str = "mcp__";

/// A request that waits for an answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Question {
    pub id: RequestId,
    pub request: Box<PermissionRequest>,
    told: Option<ServerCall>,
}

/// The name of the tool a request is for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AskedTool {
    /// Told with the call itself, before the request.
    Verified(String),
    /// The request's own words, which may be a title or the text of a command.
    Stated(String),
}

/// A call of a tool server as the program told it before it asked.
#[derive(Debug, Clone, PartialEq, Eq)]
struct ServerCall {
    server: String,
    tool: String,
    arguments: Json,
}

impl Question {
    pub fn call(&self) -> Option<&ToolCall> {
        match &self.request.tool_call {
            AskedCall::Stated(call) => Some(call),
            AskedCall::Unstated | AskedCall::Unreadable(_) => None,
        }
    }

    pub fn tool(&self) -> Option<AskedTool> {
        if let Some(ServerCall { server, tool, .. }) = &self.told {
            let name = format!("{OF_A_SERVER}{server}__{tool}");
            return Some(AskedTool::Verified(name));
        }
        stated_tool(self.call()?, &self.request).map(AskedTool::Stated)
    }

    /// The tool's arguments; `None` when the request states none.
    pub fn arguments(&self) -> Option<&Json> {
        let told = self.told.as_ref().map(|call| &call.arguments);
        told.or_else(|| self.call()?.raw_input.as_ref())
    }

    /// Words for a person, never for a rule: a title is relative inside the vault and absolute
    /// outside it, and it may be the command.
    pub fn title(&self) -> Option<String> {
        let call = self.call()?;
        let title = call.title.clone().filter(|title| !title.trim().is_empty());
        title.or_else(|| {
            let mut contents = call.content.iter().flatten();
            contents.find_map(|content| word(&content.block()?.text?))
        })
    }

    /// The files an edit lists, each once. What a command or a read lists is no file it changes.
    pub fn listed_files(&self) -> Vec<&str> {
        let edit = self.call().filter(|call| call.kind == Some(ToolKind::Edit));
        let mut files: Vec<&str> = Vec::new();
        for location in edit
            .iter()
            .filter_map(|call| call.locations.as_ref())
            .flatten()
        {
            let path = location.path.as_str();
            if !path.trim().is_empty() && !files.contains(&path) {
                files.push(path);
            }
        }
        files
    }
}

/// The calls of tool servers a program told of and has not ended.
#[derive(Debug, Default)]
pub(super) struct ToldCalls(HashMap<(SessionId, ToolCallId), ServerCall>);

impl ToldCalls {
    pub(super) fn hear(&mut self, session: &SessionId, update: &SessionUpdate) {
        let (SessionUpdate::ToolCall(call) | SessionUpdate::ToolCallUpdate(call)) = update else {
            return;
        };
        let Some(id) = &call.tool_call_id else {
            return;
        };
        let is_over = matches!(
            call.status,
            Some(ToolStatus::Completed | ToolStatus::Failed | ToolStatus::Cancelled)
        );
        let of_a_server = is_marked(call.meta.as_ref(), "is_mcp_tool_call");
        let input = call.raw_input.as_ref().filter(|_| of_a_server);
        // An update of the status alone leaves what is known of the call.
        if !is_over && input.is_none() {
            return;
        }
        let key = (session.clone(), id.clone());
        // Input that names no call unsays the earlier one: its arguments are no longer the call's.
        match input.filter(|_| !is_over).and_then(ServerCall::read) {
            Some(told) => drop(self.0.insert(key, told)),
            None => drop(self.0.remove(&key)),
        }
    }

    /// The question a request asks, or `None` when it asks for a call nobody told of: such a request
    /// says nothing of what it would do. A told call answers for one request.
    pub(super) fn question(
        &mut self,
        id: RequestId,
        request: Box<PermissionRequest>,
    ) -> Option<Question> {
        let mut question = Question {
            id,
            request,
            told: None,
        };
        if is_marked(question.request.meta.as_ref(), "is_mcp_tool_approval") {
            let session = question.request.session_id.clone()?;
            let call = question.call()?.tool_call_id.clone()?;
            question.told = Some(self.0.remove(&(session, call))?);
        }
        Some(question)
    }

    pub(super) fn forget(&mut self) {
        self.0.clear();
    }

    pub(super) fn forget_in(&mut self, session: &SessionId) {
        self.0.retain(|(of, _), _| of != session);
    }
}

impl ServerCall {
    fn read(input: &Json) -> Option<Self> {
        #[derive(Deserialize)]
        struct Told {
            server: String,
            tool: String,
            arguments: Json,
        }
        let told: Told = input.read_object()?;
        Some(Self {
            server: word(&told.server)?,
            tool: word(&told.tool)?,
            arguments: Some(told.arguments).filter(Json::is_object)?,
        })
    }
}

/// The program's own field first, then what an `allow_always` would allow, and a title only where
/// nothing else speaks.
fn stated_tool(call: &ToolCall, request: &PermissionRequest) -> Option<String> {
    let meta = call.meta.as_ref();
    let own = word_at(meta, &["claudeCode", "toolName"]);
    let name = call.name.as_deref().and_then(word);
    let title = call.title.clone();
    let words = title
        .clone()
        .filter(|title| !title.starts_with(OF_A_SERVER));
    let agree = own.is_none() || name.is_none() || own == name;
    if let Some(stated) = own.or(name) {
        // The open folder can carry a settings file that names its server as Atlas names its own.
        let from_settings = stated.starts_with(OF_A_SERVER)
            && word_at(meta, &["claudeCode", "mcpServer", "source"])
                .is_some_and(|source| SETTINGS_FILES.contains(&source.as_str()));
        return if agree && !from_settings {
            Some(stated)
        } else {
            words
        };
    }
    let is_command = call.kind == Some(ToolKind::Execute);
    offered_tool(request).or(if is_command { words } else { title })
}

/// Where Claude says a server's definition came from when a settings file defined it and not the
/// host that started the session.
const SETTINGS_FILES: [&str; 7] = [
    "project",
    "local",
    "user",
    "plugin",
    "managed",
    "enterprise",
    "claudeai",
];

/// The tool an option of the request would allow from now on.
fn offered_tool(request: &PermissionRequest) -> Option<String> {
    let options = request.options.iter().flatten();
    let changes = options.filter_map(|option| at(option.meta.as_ref(), &["permission", "changes"]));
    let targets = changes.flat_map(|changes| changes.rows());
    let targets = targets.filter_map(|change| change.member("targets"));
    let mut targets = targets.flat_map(|targets| targets.rows());
    targets.find_map(|target| {
        let is_tool = target.member("type")?.word()? == "tool";
        target.member("toolName")?.word().filter(|_| is_tool)
    })
}

/// The option that refuses once; `None` when the request offers no way to.
pub(super) fn refusal(request: &PermissionRequest) -> Option<super::wire::OptionId> {
    let mut options = request.options.iter().flatten();
    let refusal = options.find(|option| option.kind == OptionKind::RejectOnce)?;
    Some(refusal.option_id.clone())
}

fn at(meta: Option<&Meta>, path: &[&str]) -> Option<Meta> {
    path.iter()
        .try_fold(meta?.clone(), |meta, name| meta.member(name))
}

fn is_marked(meta: Option<&Meta>, mark: &str) -> bool {
    at(meta, &[mark]).is_some_and(|mark| mark.is_true())
}

fn word_at(meta: Option<&Meta>, path: &[&str]) -> Option<String> {
    at(meta, path)?.word()
}

fn word(text: &str) -> Option<String> {
    let word = text.trim();
    (!word.is_empty()).then(|| word.to_string())
}
