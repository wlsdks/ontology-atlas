//! What the Library and a Compile turn say to each other, written once here; the TypeScript copy
//! in `src/features/vault-agent/model/compile/compile-turn-protocol.ts` is generated from these
//! types (`bindings_tests.rs`). A request carries no body, scope, tool list or prompt. Progress is
//! the agent turn's own events.

use serde::{Deserialize, Serialize};
#[cfg(test)]
use ts_rs::TS;

use super::super::protocol::TurnErrorCode;

/// One raw source the Library lists.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CompileSource {
    /// From the folder's root: `sources/plan.md`.
    pub path: String,
    pub format: String,
}

/// One wiki page the Library lists, furniture left out.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CompilePage {
    /// From the folder's root, without `.md`.
    pub slug: String,
    pub title: String,
}

/// One Compile turn, asked for when the person presses Compile.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CompileTurnRequest {
    pub vault_path: String,
    /// The address the person set up.
    pub base_url: String,
    pub model: String,
    /// The brief the model is given, which the audit log records as the question.
    pub brief: String,
    /// The sources the brief names.
    pub targets: Vec<String>,
    /// Pages whose sources changed since they were written.
    pub review_pages: Vec<String>,
    /// Every source a read may open; a read of any other path is refused.
    pub sources: Vec<CompileSource>,
    /// Every page that exists; a nested or non-ASCII page is reached only through this list.
    pub pages: Vec<CompilePage>,
}

/// Why a source could not be given to the model.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum CompileSourceRefusal {
    NeedsAParser,
    UnknownFormat,
    NotInThisFolder,
    PathRefused,
    Unreadable,
}

impl CompileSourceRefusal {
    pub(crate) fn code(self) -> &'static str {
        match self {
            CompileSourceRefusal::NeedsAParser => "needs-a-parser",
            CompileSourceRefusal::UnknownFormat => "unknown-format",
            CompileSourceRefusal::NotInThisFolder => "not-in-this-folder",
            CompileSourceRefusal::PathRefused => "path-refused",
            CompileSourceRefusal::Unreadable => "unreadable",
        }
    }
}

/// A page as it was read, with the time of the version the text came from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct PageSnapshot {
    pub text: String,
    /// Whole milliseconds since 1970, as the WebView's `lastModified`.
    #[cfg_attr(test, ts(type = "number"))]
    pub mtime: i64,
}

/// What keeps a proposed page from being written: `message` is the sentence the model reads, and
/// `detail` names the one in `wiki.problem` a person reads, with its pieces.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct ProposalProblem {
    pub code: String,
    pub message: String,
    #[cfg_attr(
        test,
        ts(type = "{ key: string, values?: { [key in string]: string } }")
    )]
    pub detail: wiki_pages::Detail,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct ProposalSection {
    pub name: &'static str,
    pub entries: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct UnreadSource {
    pub path: String,
    pub refusal: CompileSourceRefusal,
    pub truncated: bool,
}

/// One page the model proposed. Nothing is written until the person presses Allow.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WikiPageProposal {
    pub path: String,
    pub slug: String,
    pub title: String,
    /// The exact text that would be written, kept when there are problems so the card can show it.
    pub page: String,
    /// The page this replaces; `null` for a new one.
    pub existing: Option<PageSnapshot>,
    /// Nothing is wrong with it, so it may be written.
    pub ok: bool,
    pub problems: Vec<ProposalProblem>,
    pub sections: Vec<ProposalSection>,
    pub citation_count: usize,
    pub sources_read: Vec<String>,
    pub sources_unreadable: Vec<UnreadSource>,
    /// Sources read only up to the character cap.
    pub sources_truncated: Vec<String>,
}

/// How a Compile turn ended. A turn that was stopped or failed proposes nothing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum CompileTurnEnd {
    Done {
        proposals: Vec<WikiPageProposal>,
    },
    /// Stop, a reload or a closed window.
    Cancelled,
    Failed {
        code: TurnErrorCode,
        /// The runner's own sentence, shown in brackets.
        detail: Option<String>,
    },
}

/// `compile_turn`'s arguments besides the event channel. `request_id` is a ticket from
/// `llm_chat_prepare`, which Stop cancels.
// Only the bindings read it: the command takes these as its own parameters.
#[cfg(test)]
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CompileTurnArgs {
    pub request_id: String,
    pub turn: CompileTurnRequest,
}
