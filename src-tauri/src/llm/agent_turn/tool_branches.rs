//! One tool call, branch for branch as the panel's MCP tool executor ran it: an unknown tool and
//! invalid arguments are answered without asking anyone; a read asks the read gate; a write asks
//! the write gate and either goes at once, runs a preview the model asked for, or waits on the
//! person's card with the server's own preview or its exact arguments. Nothing here writes a file.

use std::borrow::Cow;

use super::ordered_json::{self, Json};
use super::protocol::{ShownKind, ToolGate, ToolOutcome};
use super::provider::{AgentTool, NormalizedToolCall};
use super::scope::counted_chars;

const UNTRUSTED_OPEN: &str = "<untrusted_vault_content>\n";
const UNTRUSTED_CLOSE: &str = "\n</untrusted_vault_content>";
const HELD_MESSAGE: &str = "Nothing was written yet. The person sees this change on a card when your turn ends and decides. Do not send it again.";

const OUTSIDE_OPENED_FOLDERS: &str = "path_outside_opened_folders";
/// Beside that code when the call named no path: the map did, so the model has nothing to correct.
const UNOPENED_SOURCE_MESSAGE: &str = "This map is connected to a code folder the person has not opened. Do not call this again yet. Tell the person that they have to choose that folder in the app first.";
const ROOT_PATH_REQUIRED_MESSAGE: &str = "Nothing was connected. Call connect_project_source again with rootPath, the absolute folder that holds this project's code.";

const CONNECT_TOOL: &str = "connect_project_source";

/// A binding that leaves its folder to the server, which may keep one or infer any above the vault.
fn binds_unnamed_folder(name: &str, args: &Json) -> bool {
    name == CONNECT_TOOL
        && match args.get("rootPath") {
            None | Some(Json::Null) => true,
            Some(Json::String(path)) => super::js_text::trim(path).is_empty(),
            Some(_) => false,
        }
}

/// The call as it is judged, shown and sent: a binding that names no folder names the one it means,
/// when that is certain.
pub(crate) fn naming_its_folder(
    call: &NormalizedToolCall,
    folder_to_connect: impl FnOnce(Option<&str>) -> Option<String>,
) -> Cow<'_, NormalizedToolCall> {
    if call.args_invalid || !call.args.is_object() || !binds_unnamed_folder(&call.name, &call.args)
    {
        return Cow::Borrowed(call);
    }
    let project = match call.args.get("projectSlug") {
        Some(Json::String(project)) => Some(project.as_str()),
        _ => None,
    };
    match folder_to_connect(project) {
        Some(folder) => Cow::Owned(NormalizedToolCall {
            args: call.args.with_key("rootPath", Json::String(folder)),
            ..call.clone()
        }),
        None => Cow::Borrowed(call),
    }
}

/// Folder prose stays visibly untrusted when it is sent back to a model.
pub(crate) fn wrap_untrusted(text: &str) -> String {
    format!("{UNTRUSTED_OPEN}{text}{UNTRUSTED_CLOSE}")
}

/// The JSON a tool reply carries, read through its untrusted wrapper, as `JSON.parse` holds it;
/// `None` when it is not JSON.
pub(crate) fn read_tool_json(content: &str) -> Option<Json> {
    let inner = match (
        content.strip_prefix(UNTRUSTED_OPEN),
        content.ends_with(UNTRUSTED_CLOSE),
    ) {
        (Some(rest), true) => rest
            .get(..rest.len().saturating_sub(UNTRUSTED_CLOSE.len()))
            .unwrap_or_default(),
        _ => content,
    };
    ordered_json::parse(inner).map(|value| ordered_json::js_normalized(&value))
}

/// What one call came to.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ToolExecution {
    /// Exactly the text that goes back to the model.
    pub content: String,
    pub is_error: bool,
    pub outcome: ToolOutcome,
    pub target: String,
    pub summary: String,
    /// The concept slugs this call read: the ground for citations.
    pub read_slugs: Vec<String>,
    /// Characters of folder content this result carries.
    pub vault_chars: usize,
    /// A write sent without a card that the server answered, unless it said it wrote nothing.
    pub applied: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ServerReply {
    pub text: String,
    pub is_error: bool,
    /// The server said it changed no file.
    pub wrote_nothing: bool,
}

/// A write that waits for the person, with the exact text the card shows.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct HeldWrite {
    pub held_id: String,
    pub name: String,
    /// What Apply sends: for a previewed tool, `confirm: true`.
    pub args: Json,
    pub shown: String,
    pub shown_kind: ShownKind,
}

/// The question a gated call asks before it runs.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct GateQuestion<'a> {
    pub call_id: &'a str,
    pub name: &'a str,
    pub args: &'a Json,
    pub gate: ToolGate,
    pub previews: bool,
}

/// What a gated call may do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GateAnswer {
    /// Send the read; `false` refuses it unsent (a path outside the opened folders).
    Read { send: bool },
    /// `apply`: the write goes now without a card. `may_preview`: a `confirm: false` preview of
    /// these arguments may run before the person decides.
    Write { apply: bool, may_preview: bool },
}

impl GateAnswer {
    /// Nothing is read, previewed or applied.
    pub(crate) const fn refusing(gate: ToolGate) -> Self {
        match gate {
            ToolGate::Read => Self::Read { send: false },
            ToolGate::Write => Self::Write {
                apply: false,
                may_preview: false,
            },
        }
    }
}

/// What the call's surroundings provide: the server, the gate, and where a held write goes.
pub(crate) trait CallPorts {
    /// `Err` carries the failure text; only its leading code ever reaches the model.
    fn call_server(&mut self, name: &str, args: &Json) -> Result<ServerReply, String>;
    /// `None`: the turn was cancelled while the question waited.
    fn ask_gate(&mut self, question: &GateQuestion<'_>) -> Option<GateAnswer>;
    fn hold(&mut self, call_id: &str, held: HeldWrite);
}

/// How a call ended: an execution to send back, a thrown failure, or a cancelled gate.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum CallEnd {
    Done(ToolExecution),
    Failed(String),
    Cancelled,
}

/// The concept slugs a reply names (`"slug": "…"`), read from the text that was actually sent.
pub(crate) fn slugs_in_reply(text: &str) -> Vec<String> {
    let mut slugs: Vec<String> = Vec::new();
    let marker = "\"slug\"";
    let mut from = 0;
    while let Some(offset) = text.get(from..).and_then(|rest| rest.find(marker)) {
        let start = from + offset;
        match slug_value_at(text, start + marker.len()) {
            Some((escaped, end)) => {
                // A slug cut in half by the reply limit was not read whole.
                if let Some(Json::String(slug)) = ordered_json::parse(&format!("\"{escaped}\""))
                    && !slugs.contains(&slug)
                {
                    slugs.push(slug);
                }
                from = end;
            }
            None => from = start + 1,
        }
    }
    slugs
}

/// `\s*:\s*"((?:[^"\\]|\\.)+)"` from `at`: the escaped value and the end of the match.
fn slug_value_at(text: &str, at: usize) -> Option<(&str, usize)> {
    use super::js_text::is_space;
    let rest = text.get(at..)?;
    let rest = rest.trim_start_matches(is_space).strip_prefix(':')?;
    let rest = rest.trim_start_matches(is_space).strip_prefix('"')?;
    let value_start = text.len() - rest.len();
    let mut characters = rest.char_indices();
    while let Some((index, character)) = characters.next() {
        match character {
            '"' if index > 0 => {
                let value = rest.get(..index)?;
                return Some((value, value_start + index + 1));
            }
            '"' => return None,
            '\\' => match characters.next() {
                Some((_, '\n' | '\r' | '\u{2028}' | '\u{2029}')) | None => return None,
                Some(_) => {}
            },
            _ => {}
        }
    }
    None
}

/// The target a tool row shows: a slug, a path or a count. Empty when there is none.
fn target_of(args: &Json) -> String {
    for key in ["slug", "path", "from", "projectSlug", "id"] {
        if let Some(Json::String(value)) = args.get(key) {
            let value = super::js_text::trim(value);
            if !value.is_empty() {
                return value.to_string();
            }
        }
    }
    for key in ["slugs", "concepts", "relations"] {
        if let Some(Json::Array(items)) = args.get(key)
            && !items.is_empty()
        {
            return format!("{} {key}", items.len());
        }
    }
    String::new()
}

fn execution(
    name: &str,
    args: &Json,
    content: String,
    outcome: ToolOutcome,
    is_error: bool,
    read_slugs: Vec<String>,
) -> ToolExecution {
    let target = target_of(args);
    let summary = if target.is_empty() {
        name.to_string()
    } else {
        format!("{name} {target}")
    };
    let vault_chars = match outcome {
        ToolOutcome::Ok | ToolOutcome::Error => counted_chars(&content),
        _ => 0,
    };
    ToolExecution {
        content,
        is_error,
        outcome,
        target,
        summary,
        read_slugs,
        vault_chars,
        applied: false,
    }
}

fn error_json(code: &str) -> String {
    ordered_json::to_text(&Json::object(vec![("error", Json::str(code))]))
}

fn error_with_message(code: &str, message: &str) -> String {
    ordered_json::to_text(&Json::object(vec![
        ("error", Json::str(code)),
        ("message", Json::str(message)),
    ]))
}

/// A thrown call goes back to the model as its code alone: the thrown text may hold what a
/// server answered, which no audit line names.
pub(crate) fn failed_execution(name: &str, code: &str) -> ToolExecution {
    let content = if code == OUTSIDE_OPENED_FOLDERS {
        error_with_message(code, UNOPENED_SOURCE_MESSAGE)
    } else {
        error_json(code)
    };
    ToolExecution {
        content,
        is_error: true,
        outcome: ToolOutcome::Error,
        target: String::new(),
        summary: name.to_string(),
        read_slugs: Vec::new(),
        vault_chars: 0,
        applied: false,
    }
}

fn answered(name: &str, args: &Json, reply: &ServerReply) -> ToolExecution {
    let content = wrap_untrusted(&reply.text);
    let (outcome, slugs) = if reply.is_error {
        (ToolOutcome::Error, Vec::new())
    } else {
        (ToolOutcome::Ok, slugs_in_reply(&reply.text))
    };
    execution(name, args, content, outcome, reply.is_error, slugs)
}

/// One turn's tool calls; the held-write sequence counts across the turn.
pub(crate) struct ToolBranches<'a> {
    tools: &'a [AgentTool],
    held_sequence: u32,
}

impl<'a> ToolBranches<'a> {
    pub(crate) fn new(tools: &'a [AgentTool]) -> Self {
        ToolBranches {
            tools,
            held_sequence: 0,
        }
    }

    #[expect(
        clippy::too_many_lines,
        reason = "kept whole until the function-size follow-up splits it"
    )]
    pub(crate) fn run(&mut self, call: &NormalizedToolCall, ports: &mut impl CallPorts) -> CallEnd {
        let Some(tool) = self.tools.iter().find(|tool| tool.name == call.name) else {
            let names = self
                .tools
                .iter()
                .map(|tool| Json::str(&tool.name))
                .collect();
            let content = ordered_json::to_text(&Json::object(vec![
                ("error", Json::str("unknown_tool")),
                ("tools", Json::Array(names)),
            ]));
            let empty = Json::Object(Vec::new());
            return CallEnd::Done(execution(
                &call.name,
                &empty,
                content,
                ToolOutcome::UnknownTool,
                true,
                Vec::new(),
            ));
        };
        if call.args_invalid || !call.args.is_object() {
            let empty = Json::Object(Vec::new());
            return CallEnd::Done(execution(
                &call.name,
                &empty,
                error_json("invalid_arguments"),
                ToolOutcome::ArgsInvalid,
                true,
                Vec::new(),
            ));
        }
        let args = &call.args;
        // Which folder the call means is not certain, so neither the gate nor a card can judge it.
        if binds_unnamed_folder(&call.name, args) {
            return CallEnd::Done(execution(
                &call.name,
                args,
                error_with_message("root_path_required", ROOT_PATH_REQUIRED_MESSAGE),
                ToolOutcome::ArgsInvalid,
                true,
                Vec::new(),
            ));
        }
        let question = GateQuestion {
            call_id: &call.id,
            name: &call.name,
            args,
            gate: if tool.read_only {
                ToolGate::Read
            } else {
                ToolGate::Write
            },
            previews: tool.previews,
        };
        let Some(answer) = ports.ask_gate(&question) else {
            return CallEnd::Cancelled;
        };
        // An answer of the other kind fails closed: nothing is read, previewed or applied.
        let (send, apply, may_preview) = match answer {
            GateAnswer::Read { send } if tool.read_only => (send, false, false),
            GateAnswer::Write { apply, may_preview } if !tool.read_only => {
                (false, apply, may_preview)
            }
            _ => (false, false, false),
        };
        if tool.read_only {
            if !send {
                return CallEnd::Done(execution(
                    &call.name,
                    args,
                    error_json(OUTSIDE_OPENED_FOLDERS),
                    ToolOutcome::Error,
                    true,
                    Vec::new(),
                ));
            }
            return Self::sent(&call.name, args, ports);
        }

        let asks_preview = matches!(args.get("confirm"), Some(Json::Bool(false)));
        let preview_allowed = tool.previews && may_preview;
        // A preview the model asked for changes nothing, so it goes like a read.
        if tool.previews && asks_preview && preview_allowed {
            return Self::sent(&call.name, args, ports);
        }
        if !asks_preview && apply {
            return match ports.call_server(&call.name, args) {
                Ok(reply) => CallEnd::Done(ToolExecution {
                    applied: !reply.wrote_nothing,
                    ..answered(&call.name, args, &reply)
                }),
                Err(message) => CallEnd::Failed(message),
            };
        }
        self.held_sequence += 1;
        let base = if call.id.is_empty() { "call" } else { &call.id };
        let held_id = format!("{base}-{}", self.held_sequence);
        let held = if preview_allowed && !asks_preview {
            let preview_args = args.with_key("confirm", Json::Bool(false));
            let preview = match ports.call_server(&call.name, &preview_args) {
                Ok(reply) => reply,
                Err(message) => return CallEnd::Failed(message),
            };
            if preview.is_error {
                return CallEnd::Done(execution(
                    &call.name,
                    args,
                    wrap_untrusted(&preview.text),
                    ToolOutcome::Error,
                    true,
                    Vec::new(),
                ));
            }
            HeldWrite {
                held_id,
                name: call.name.clone(),
                args: args.with_key("confirm", Json::Bool(true)),
                shown: preview.text,
                shown_kind: ShownKind::Preview,
            }
        } else {
            // Without `confirm: true` the server would only preview what the person applied.
            let args = if tool.previews {
                args.with_key("confirm", Json::Bool(true))
            } else {
                args.clone()
            };
            HeldWrite {
                held_id,
                name: call.name.clone(),
                shown: ordered_json::to_pretty_text(&args),
                args,
                shown_kind: ShownKind::Arguments,
            }
        };
        ports.hold(&call.id, held);
        let content = ordered_json::to_text(&Json::object(vec![
            ("ok", Json::Bool(false)),
            ("waitingForPerson", Json::Bool(true)),
            ("message", Json::str(HELD_MESSAGE)),
        ]));
        CallEnd::Done(execution(
            &call.name,
            args,
            content,
            ToolOutcome::BlockedWrite,
            false,
            Vec::new(),
        ))
    }

    fn sent(name: &str, args: &Json, ports: &mut impl CallPorts) -> CallEnd {
        match ports.call_server(name, args) {
            Ok(reply) => CallEnd::Done(answered(name, args, &reply)),
            Err(message) => CallEnd::Failed(message),
        }
    }
}
