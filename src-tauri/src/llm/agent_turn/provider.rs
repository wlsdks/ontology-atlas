//! Where the three vendors and the local model take one form: each adapter composes a body from
//! one turn assembly and reads an answer into one normalized response. Bodies are compact JSON
//! byte for byte as the panel's TypeScript adapters wrote them (`goldens/typescript/bodies.json`).

mod anthropic;
mod gemini;
mod local;
mod openai;

use super::ordered_json::{self, Json};
use super::protocol::ProviderName;

/// A retired model name fails visibly rather than switching models.
const ANTHROPIC_DEFAULT_MODEL: &str = "claude-opus-5";
const OPENAI_DEFAULT_MODEL: &str = "gpt-5.1";
const GEMINI_DEFAULT_MODEL: &str = "gemini-2.5-pro";

/// One tool as the provider is shown it.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct AgentTool {
    pub name: String,
    pub description: String,
    /// The input schema in the key order the WebView received it.
    pub parameters: Json,
    pub read_only: bool,
    /// The tool takes `confirm`, so `confirm: false` answers with a preview.
    pub previews: bool,
}

impl AgentTool {
    /// The bridge's catalog entry as the panel held it: its schema serialized by `serde_json`
    /// and read back by `JSON.parse`.
    pub(crate) fn from_catalog(tool: &crate::vault_agent_tools::VaultAgentTool) -> AgentTool {
        AgentTool {
            name: tool.name.clone(),
            description: tool.description.clone(),
            parameters: ordered_json::js_normalized(&ordered_json::from_serde(&tool.input_schema)),
            read_only: tool.read_only,
            previews: tool.previews,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ToolResultPayload {
    pub id: String,
    pub name: String,
    pub content: String,
    pub is_error: bool,
}

/// A required tool call was ignored: the turn is resent with one correction.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Retry {
    pub expected_tool: String,
    pub instruction: String,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct WireExchange {
    /// The vendor's assistant turn as received; editing Anthropic's thinking blocks gets the
    /// next round trip rejected.
    pub assistant: Json,
    pub tool_results: Vec<ToolResultPayload>,
    pub retry: Option<Retry>,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct TurnAssembly<'a> {
    pub model: &'a str,
    pub system: &'a str,
    pub user_text: &'a str,
    pub screen_context_block: &'a str,
    pub exchanges: &'a [WireExchange],
    pub tools: &'a [AgentTool],
}

impl TurnAssembly<'_> {
    fn first_user_text(&self) -> String {
        format!("{}\n\n{}", self.screen_context_block, self.user_text)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct NormalizedToolCall {
    pub id: String,
    pub name: String,
    /// As `JSON.parse` holds them; meaningful only when `args_invalid` is false.
    pub args: Json,
    pub args_invalid: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum NormalizedStop {
    End,
    Tool,
    /// The output limit: the text is cut short, and a tool call's arguments may be too.
    Length,
    Refusal,
    Error,
    /// Any other reason, as the provider spelled it (`MALFORMED_FUNCTION_CALL`), when it gave one.
    Other(Option<String>),
}

impl NormalizedStop {
    // The goldens' spelling of a stop.
    #[cfg(test)]
    pub(crate) fn name(&self) -> &'static str {
        match self {
            NormalizedStop::End => "end",
            NormalizedStop::Tool => "tool",
            NormalizedStop::Length => "length",
            NormalizedStop::Refusal => "refusal",
            NormalizedStop::Error => "error",
            NormalizedStop::Other(_) => "other",
        }
    }

    /// The reason as given, for a stop the turn does not know.
    fn other(reason: Option<&str>) -> NormalizedStop {
        NormalizedStop::Other(reason.map(str::to_string))
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct NormalizedResponse {
    pub text: String,
    pub tool_calls: Vec<NormalizedToolCall>,
    pub stop: NormalizedStop,
    /// The assistant turn as received, resent in the next body.
    pub raw: Json,
    /// The one line the panel shows for an error or a refusal.
    pub error_message: Option<String>,
}

fn invalid_response(path: &str) -> NormalizedResponse {
    NormalizedResponse {
        text: String::new(),
        tool_calls: Vec::new(),
        stop: NormalizedStop::Error,
        raw: Json::Null,
        error_message: Some(format!("invalid-provider-response: {path}")),
    }
}

/// The answer read twice: as received (resent) and as `JSON.parse` holds it (read).
struct Answer {
    raw: Json,
    read: Json,
}

/// A JSON object, or `None` for anything else (`readResponseObject`).
fn read_answer(body: &str) -> Option<Answer> {
    let raw = ordered_json::parse(body)?;
    raw.is_object().then(|| Answer {
        read: ordered_json::js_normalized(&raw),
        raw,
    })
}

/// A readable error line from the body, when the vendor put one there.
fn vendor_error_message(read: &Json) -> Option<String> {
    let message = match read.get("error")? {
        Json::String(text) => text.clone(),
        error @ Json::Object(_) => error.get("message")?.as_str()?.to_string(),
        _ => return None,
    };
    (!message.is_empty()).then_some(message)
}

/// The assistant turn as the next body carries it: exactly as received, in the model's key
/// order and number text, so `12.0` or a twenty-digit integer goes back as the model wrote it.
pub(crate) fn resent(raw: &Json) -> Json {
    raw.clone()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Review {
    Accept,
    Retry {
        expected_tool: String,
        message: String,
    },
    Fail {
        expected_tool: String,
        message: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Adapter {
    Anthropic,
    Openai,
    Gemini,
    Local,
    /// A local model on a Build from code turn: no forced reads, no closing synthesis.
    LocalConstruction,
}

impl Adapter {
    pub(crate) fn for_turn(provider: ProviderName, construction: bool) -> Adapter {
        match provider {
            ProviderName::Anthropic => Adapter::Anthropic,
            ProviderName::Openai => Adapter::Openai,
            ProviderName::Gemini => Adapter::Gemini,
            ProviderName::Local if construction => Adapter::LocalConstruction,
            ProviderName::Local => Adapter::Local,
        }
    }

    /// A vendor's model is fixed here; only the person's computer knows a local model's name.
    pub(crate) fn model(self, requested: Option<&str>) -> String {
        match self {
            Adapter::Anthropic => ANTHROPIC_DEFAULT_MODEL.to_string(),
            Adapter::Openai => OPENAI_DEFAULT_MODEL.to_string(),
            Adapter::Gemini => GEMINI_DEFAULT_MODEL.to_string(),
            Adapter::Local | Adapter::LocalConstruction => {
                requested.unwrap_or_default().to_string()
            }
        }
    }

    pub(crate) fn build_body(self, turn: &TurnAssembly<'_>) -> String {
        match self {
            Adapter::Anthropic => anthropic::build_body(turn),
            Adapter::Openai => ordered_json::to_text(&openai::body(turn)),
            Adapter::Gemini => gemini::build_body(turn),
            Adapter::Local => local::build_body(turn),
            Adapter::LocalConstruction => local::build_construction_body(turn),
        }
    }

    pub(crate) fn parse_response(self, body: &str) -> NormalizedResponse {
        match self {
            Adapter::Anthropic => anthropic::parse_response(body),
            Adapter::Gemini => gemini::parse_response(body),
            Adapter::Openai | Adapter::Local | Adapter::LocalConstruction => {
                openai::parse_response(body)
            }
        }
    }

    /// A provider's own enforcement after parsing, before the text is accepted.
    pub(crate) fn review(self, turn: &TurnAssembly<'_>, response: &NormalizedResponse) -> Review {
        match self {
            Adapter::Local => local::review_response(turn, response),
            _ => Review::Accept,
        }
    }
}
