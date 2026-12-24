//! The API-key agent's tools: the bundled MCP program, the same one Claude Code and Codex run,
//! started as a child of the app for one conversation and asked over stdio.
//!
//! The agent's turn (`llm::agent_turn`) names a tool the model chose, its arguments, the vault and
//! the conversation; the WebView names none of them and never reads a reply. This module writes
//! only `initialize` and `tools/call`, and a call whose tool is not on the allowlist is refused
//! before a vault is resolved or a child is started. The allowlist is the server's construction
//! profile (no delete, merge or rename) plus `get_constellation`. The server runs with write
//! consent off: the WebView answers before each write whether it waits for the person, with the
//! policy the ACP chat uses, and a write that waits is held here with its exact arguments. The
//! card's Apply names the held write's id and this module sends what it held, nothing the WebView
//! sends back.
//!
//! Every reply leaves this module cut to a cap, and a reply cut short carries no revision, so a write
//! cannot name the version of a text the model saw only in part. It is remembered with its
//! conversation, so the audit line records every reply a request body carries. A child is killed,
//! and its held writes forgotten, when its conversation ends, when the same conversation names
//! another vault, when its window reloads or closes, and when the app quits.

use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::coded_error::coded;
use crate::llm::agent_turn::protocol::ApplyHeldReply;
use crate::llm_audit::{AuditToolReply, sha256_hex};

mod bound_folders;
pub(crate) mod code_reach;
mod connected_folder;
#[cfg(test)]
pub(crate) mod tests;

pub(crate) use connected_folder::folder_to_connect;

const REGISTRY_JSON: &str = include_str!("../crates/mcp-server/surface/registry.json");
const TOOLS_JSON: &str = include_str!("../crates/mcp-server/surface/tools.json");

/// The one read the construction profile leaves out that the panel's map needs.
const EXTRA_TOOL: &str = "get_constellation";
/// The characters of one reply that reach the provider; the rest is cut and the cut is said.
pub(crate) const REPLY_CHAR_CAP: usize = 6_000;
/// The same for a reply that carries a revision, which must show the whole text it names: the
/// longest body a write may leave (24,576 bytes), twice over for what JSON escapes, and the rest.
pub(crate) const REVISION_REPLY_CHAR_CAP: usize = 2 * 24_576 + REPLY_CHAR_CAP;
const REVISION_LENGTH: usize = 16;
/// A protocol line longer than this ends the child, as `gray_area/rpc.rs` does.
const MAX_RPC_LINE: u64 = 8 * 1024 * 1024;
/// The first start can be slow while macOS checks the program's signature.
const START_DEADLINE: Duration = Duration::from_secs(30);
/// A survey of a large repository is the slowest tool.
const CALL_DEADLINE: Duration = Duration::from_secs(120);
/// Replies one conversation keeps for the audit; a longer conversation forgets the oldest.
const REMEMBERED_REPLIES: usize = 512;

/// One tool as the provider sees it, verbatim from the server's surface.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultAgentTool {
    pub name: String,
    pub description: String,
    pub input_schema: Value,
    /// The server's own `readOnlyHint`.
    pub read_only: bool,
    /// Whether the tool takes `confirm`, so `confirm: false` answers with a preview.
    pub previews: bool,
}

/// What a call answered, as it will be sent. It never crosses to the WebView.
#[derive(Debug, Clone)]
pub struct VaultAgentToolReply {
    pub text: String,
    pub is_error: bool,
    /// The server said it changed no file: it previewed, or found nothing to change.
    pub wrote_nothing: bool,
}

static TOOLS: LazyLock<Vec<VaultAgentTool>> = LazyLock::new(load_tools);

fn load_tools() -> Vec<VaultAgentTool> {
    let registry: Value = serde_json::from_str(REGISTRY_JSON).unwrap_or(Value::Null);
    let surface: Value = serde_json::from_str(TOOLS_JSON).unwrap_or(Value::Null);
    let mut names: Vec<String> = registry
        .get("constructionTools")
        .and_then(Value::as_array)
        .map_or_default(|names| {
            names
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        });
    names.push(EXTRA_TOOL.to_string());
    let Some(rows) = surface.as_array() else {
        return Vec::new();
    };
    rows.iter()
        .filter_map(|row| {
            let name = row.get("name")?.as_str()?;
            if !names.iter().any(|allowed| allowed == name) {
                return None;
            }
            let input_schema = row.get("inputSchema")?.clone();
            Some(VaultAgentTool {
                name: name.to_string(),
                description: row.get("description")?.as_str()?.to_string(),
                previews: input_schema.pointer("/properties/confirm").is_some(),
                read_only: row
                    .pointer("/annotations/readOnlyHint")
                    .and_then(Value::as_bool)
                    == Some(true),
                input_schema,
            })
        })
        .collect()
}

pub(crate) fn allowed_tools() -> &'static [VaultAgentTool] {
    &TOOLS
}

pub(crate) fn is_allowed(name: &str) -> bool {
    TOOLS.iter().any(|tool| tool.name == name)
}

/// The program a child runs: the bundled server, or in tests a stand-in.
#[derive(Debug, Clone)]
pub(crate) struct Program {
    pub path: PathBuf,
    pub args: Vec<String>,
    /// The name the child is told in `initialize`; the server stamps `created_by: agent:<name>`.
    pub client: String,
}

/// What the model is told of a path no opened folder holds; the read gate's refusal says the same.
const OUTSIDE_OPENED_FOLDERS: &str = "path_outside_opened_folders";

const DEFAULT_CLIENT: &str = "atlas-vault-agent";

/// The provider the WebView names, kept to a short lowercase word so it cannot pass anything else.
fn client_name(agent: Option<&str>) -> String {
    agent
        .map(str::trim)
        .filter(|name| {
            !name.is_empty()
                && name.len() <= 32
                && name
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        })
        .unwrap_or(DEFAULT_CLIENT)
        .to_string()
}

pub(crate) fn bundled_program(agent: Option<&str>) -> Result<Program, String> {
    let path = crate::agent_setup::resolve_bundled_binary()
        .map_err(|error| coded("tools-unavailable", error))?;
    if !crate::agent_setup::is_built(&path) {
        return Err(coded(
            "tools-unavailable",
            "the bundled MCP server is missing",
        ));
    }
    Ok(Program {
        path,
        args: Vec::new(),
        client: client_name(agent),
    })
}

/// The folder Atlas made the vault in: `<project>/atlas`, and only while that project is a granted
/// source and not a position the picker refuses (home, a system folder), a folder that holds the
/// home folder, nor the container the app grants to itself. `read_picked_folder` and `read_code_reach` tell the page the same answer, which
/// its permission rules go by. Without it the server finds the repository by itself, which for
/// `<project>/atlas` may be the vault alone.
pub(crate) fn project_root(vault: &Path) -> Option<PathBuf> {
    if vault.file_name()? != "atlas" {
        return None;
    }
    let parent = vault.parent()?;
    // A vault at a filesystem root has no project above it.
    parent.parent()?;
    (crate::vault::grants::is_source_granted(parent)
        && !is_the_apps_container(parent)
        && crate::vault_root_rejection(parent).is_none()
        && !project_source::is_too_wide_to_infer(parent)
        && !crate::harness_source::bound_inside_a_hidden_folder(parent)
        && !is_code_itself(vault))
    .then(|| parent.to_path_buf())
}

fn is_the_apps_container(folder: &Path) -> bool {
    use crate::vault::grants::comparable;
    crate::vault::location::just_start_container()
        .is_some_and(|container| comparable(&container) == comparable(folder))
}

/// `project_root` of a vault by the path the page holds, spelled as the page would: it and the
/// agents compare paths as text. The page's own parent folder counts only when it leads to that
/// project, since a vault reached by a link has another one.
pub(crate) fn opened_project(vault_path: &str) -> Option<String> {
    let project = project_root(&vault_root(vault_path).ok()?)?;
    let spelled = Path::new(vault_path)
        .parent()
        .filter(|parent| is_same_folder(parent, &project))
        .map_or_else(|| plainly_spelled(project), Path::to_path_buf);
    Some(spelled.to_string_lossy().into_owned())
}

/// Whether two paths, however they are spelled, lead to one folder.
fn is_same_folder(one: &Path, other: &Path) -> bool {
    real_folder(one).is_some_and(|folder| real_folder(other) == Some(folder))
}

/// Where a path leads; `None` when nothing is there, or the disk may not be asked about it.
fn real_folder(path: &Path) -> Option<PathBuf> {
    crate::vault::scope::may_look_at(path)
        .then(|| confined_files::real_path(path).ok())
        .flatten()
}

/// A folder as another program and the page take it: without the `\\?\` Windows may put before it.
fn plainly_spelled(folder: PathBuf) -> PathBuf {
    confined_files::real_path(&folder).unwrap_or(folder)
}

/// A repository that is itself called `atlas`, opened as it is: the folder above is not its code.
fn is_code_itself(vault: &Path) -> bool {
    confined_files::VaultRoot::open(vault)
        .is_ok_and(|root| folder_answers::picked_folder::read_picked_folder(&root).is_code)
}

/// Whether the repository the server would find around the vault is one the app refuses, and so
/// never grants with the vault: Git answers with a home folder kept in Git from any folder below.
fn stands_in_refused_repository(vault: &Path) -> bool {
    vault.ancestors().any(|folder| folder.join(".git").exists())
        && !matches!(crate::git::find_repo_root(vault), Ok(Some(_)))
}

/// Only what the server and the `git` it reads with need; nothing of the app's own environment.
fn child_environment(vault: &Path) -> Vec<(String, std::ffi::OsString)> {
    let mut kept: Vec<(String, std::ffi::OsString)> = Vec::new();
    if cfg!(windows) {
        for name in ["PATH", "SystemRoot", "SystemDrive", "TEMP", "TMP"] {
            if let Some(value) = std::env::var_os(name) {
                kept.push((name.to_string(), value));
            }
        }
    } else {
        kept.push(("PATH".into(), "/usr/bin:/bin:/usr/sbin:/sbin".into()));
    }
    // Both folders in one spelling: the server says whether they are one by comparing them.
    let vault_folder = plainly_spelled(vault.to_path_buf()).into_os_string();
    kept.push(("OATLAS_VAULT".into(), vault_folder));
    kept.push(("OATLAS_TOOL_PROFILE".into(), "construction".into()));
    if let Some(root) = project_root(vault)
        .or_else(|| stands_in_refused_repository(vault).then(|| vault.to_path_buf()))
    {
        kept.push((
            "OATLAS_REPO_ROOT".into(),
            plainly_spelled(root).into_os_string(),
        ));
    }
    kept
}

/// The granted vault, with a coded failure: no call has gone out when it fails.
fn vault_root(vault_path: &str) -> Result<PathBuf, String> {
    crate::canonical_root(vault_path).map_err(|error| {
        if error == "vault-root-not-granted" {
            error
        } else {
            coded("vault-path-unresolvable", error)
        }
    })
}

/// What a request asked the server for, which decides what a lost answer means for the vault.
#[derive(Debug, Clone, Copy)]
enum Asked {
    /// `initialize`: no change was asked for, so a server that does not answer did not start.
    Start,
    /// `tools/call`: the whole line went out, so the change may have been written.
    Change,
}

/// How a request that went out was left without an answer that confirms it.
#[derive(Debug, Clone, Copy)]
enum Lost<'a> {
    Late,
    Ended,
    NoResult,
    /// A JSON-RPC error the server can also send after the tool ran: `Internal error` (-32603)
    /// follows a handler that escaped its own guard or a result that could not be written.
    Failed(&'a Value),
}

/// JSON-RPC errors the server answers before any handler runs: a line that is not a request,
/// an unknown method, or `tools/call` params that are not a call (`protocol/methods.rs`).
const REFUSED_BEFORE_RUN: [i64; 4] = [-32700, -32600, -32601, -32602];

/// `tools-unavailable` and `tools-refused` say nothing was written, so only a start may answer
/// them once the line went out; after a change, `tools-timed-out` and `tools-ended` leave the
/// write unconfirmed. `approval-not-written.contract` holds the page's list to these arms.
fn unanswered(asked: Asked, method: &str, lost: Lost<'_>) -> String {
    match (asked, lost) {
        (Asked::Start, Lost::Late) => coded("tools-unavailable", format!("{method} timed out")),
        (Asked::Start, Lost::Ended) => coded("tools-unavailable", "the server ended"),
        (Asked::Start, Lost::NoResult) => coded("tools-unavailable", "an answer without a result"),
        (Asked::Start, Lost::Failed(error)) => coded("tools-refused", error),
        (Asked::Change, Lost::Late) => coded("tools-timed-out", method),
        (Asked::Change, Lost::Ended) => coded("tools-ended", "the server ended"),
        (Asked::Change, Lost::NoResult) => coded("tools-ended", "an answer without a result"),
        (Asked::Change, Lost::Failed(error)) => coded("tools-ended", error),
    }
}

/// The server's fixed words for a handler that panicked (`dispatch.rs`, `unexpected_stop`), which
/// it answers as an ordinary `isError` reply although a write may already be on disk.
fn stopped_unexpectedly(name: &str, reply: &VaultAgentToolReply) -> bool {
    reply.is_error
        && reply
            .text
            .starts_with(&format!("Error: Tool \"{name}\" stopped unexpectedly: "))
}

/// Whether a write's answer says no file changed: `changed` for the call, or for every row of a
/// batch. An answer that says neither is not read as one or the other.
fn says_nothing_was_written(text: &str) -> bool {
    let Ok(answer) = serde_json::from_str::<Value>(text) else {
        return false;
    };
    let changed = |row: &Value| row.get("changed").and_then(Value::as_bool);
    changed(&answer).map_or_else(
        || {
            ["concepts", "relations", "patches"]
                .iter()
                .find_map(|rows| answer.get(rows)?.as_array())
                .is_some_and(|rows| rows.iter().all(|row| changed(row) != Some(true)))
        },
        |changed| !changed,
    )
}

/// One running server for one conversation and one vault.
pub(crate) struct ToolChild {
    vault: PathBuf,
    /// Shared with the conversation's slot, so a close can kill the child while a call waits on it.
    process: Arc<Mutex<Child>>,
    input: ChildStdin,
    replies: Receiver<Value>,
    next_id: u64,
}

impl ToolChild {
    pub(crate) fn start(program: &Program, vault: &Path) -> Result<Self, String> {
        let mut command = Command::new(&program.path);
        crate::child_process::no_console::hide_console(&mut command);
        command
            .args(&program.args)
            .current_dir(vault)
            .env_clear()
            .envs(child_environment(vault))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let mut child = command
            .spawn()
            .map_err(|error| coded("tools-unavailable", error))?;
        let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(coded("tools-unavailable", "no pipes"));
        };
        let (send, replies) = mpsc::channel();
        // Never joined: a program the server started may keep the pipe open past the server's
        // end, and a close must not wait on it. The thread ends with the pipe.
        thread::spawn(move || {
            let mut stream = BufReader::new(output);
            loop {
                let mut line = Vec::new();
                let read = stream
                    .by_ref()
                    .take(MAX_RPC_LINE + 1)
                    .read_until(b'\n', &mut line);
                if read.is_err() || line.is_empty() || line.len() as u64 > MAX_RPC_LINE {
                    break;
                }
                // A line that is not JSON is not an answer; the server writes none.
                if let Ok(value) = serde_json::from_slice::<Value>(&line)
                    && send.send(value).is_err()
                {
                    break;
                }
            }
        });
        let mut started = Self {
            vault: vault.to_path_buf(),
            process: Arc::new(Mutex::new(child)),
            input,
            replies,
            next_id: 1,
        };
        started.request(
            Asked::Start,
            "initialize",
            &json!({"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":program.client,"version":"1"}}),
            START_DEADLINE,
        )?;
        started.send_line(&json!({"jsonrpc":"2.0","method":"notifications/initialized"}))?;
        Ok(started)
    }

    pub(crate) fn vault(&self) -> &Path {
        &self.vault
    }

    #[cfg(test)]
    pub(crate) fn id(&self) -> u32 {
        lock(&self.process).id()
    }

    fn send_line(&mut self, line: &Value) -> Result<(), String> {
        writeln!(self.input, "{line}").map_err(|error| coded("tools-unavailable", error))?;
        self.input
            .flush()
            .map_err(|error| coded("tools-unavailable", error))
    }

    fn request(
        &mut self,
        asked: Asked,
        method: &str,
        params: &Value,
        within: Duration,
    ) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        self.send_line(&json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}))?;
        let deadline = Instant::now() + within;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let row = self
                .replies
                .recv_timeout(left)
                .map_err(|error| match error {
                    RecvTimeoutError::Timeout => unanswered(asked, method, Lost::Late),
                    // The reading thread ended: the server closed its output, so no answer comes.
                    RecvTimeoutError::Disconnected => unanswered(asked, method, Lost::Ended),
                })?;
            if row.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            if let Some(error) = row.get("error") {
                let before_run = error
                    .get("code")
                    .and_then(Value::as_i64)
                    .is_some_and(|code| REFUSED_BEFORE_RUN.contains(&code));
                return Err(if before_run {
                    coded("tools-refused", error)
                } else {
                    unanswered(asked, method, Lost::Failed(error))
                });
            }
            return row
                .get("result")
                .cloned()
                .ok_or_else(|| unanswered(asked, method, Lost::NoResult));
        }
    }

    pub(crate) fn call(&mut self, name: &str, arguments: &Value) -> Result<Value, String> {
        self.request(
            Asked::Change,
            "tools/call",
            &json!({"name": name, "arguments": arguments}),
            CALL_DEADLINE,
        )
    }
}

impl Drop for ToolChild {
    fn drop(&mut self) {
        {
            let mut process = lock(&self.process);
            let _ = process.kill();
            let _ = process.wait();
        }
    }
}

/// A reply sent to the provider, kept so the audit line can name it.
#[derive(Debug, Clone)]
struct RememberedReply {
    tool: String,
    /// The reply as a JSON string literal without its quotes: how a request body carries it.
    escaped: String,
    chars: usize,
    sha256: String,
}

/// A conversation's child, and a second handle on its process that a close takes without
/// waiting for a call in flight.
#[derive(Default)]
struct Slot {
    held: Mutex<Option<ToolChild>>,
    process: Mutex<Option<Arc<Mutex<Child>>>>,
}

impl Slot {
    fn kill(&self) {
        if let Some(process) = lock(&self.process).take() {
            let _ = lock(&process).kill();
        }
    }
}

/// A write the person decides on the card: the model's own arguments, kept as the compact JSON
/// the turn read, and the vault they were meant for.
#[derive(Debug, Clone)]
struct HeldWrite {
    id: String,
    name: String,
    arguments: String,
    vault: PathBuf,
}

#[derive(Default)]
pub(crate) struct Conversations {
    children: Mutex<HashMap<String, Arc<Slot>>>,
    replies: Mutex<HashMap<String, Vec<RememberedReply>>>,
    held: Mutex<HashMap<String, Vec<HeldWrite>>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn conversation_key(window: &str, conversation: &str) -> String {
    format!("{window}\u{0}{conversation}")
}

fn reply_text(result: &Value) -> String {
    result
        .get("content")
        .and_then(Value::as_array)
        .map_or_default(|parts| {
            parts
                .iter()
                .filter_map(|part| part.get("text").and_then(Value::as_str))
                .collect::<Vec<_>>()
                .join("\n")
        })
}

/// Every revision the reply's JSON gives under a key such as `revision` or `currentRevision`. A quote
/// inside a body is escaped there, so text that only looks like a revision is not one.
fn revisions_in(text: &str) -> HashSet<&str> {
    text.split("evision\":\"")
        .skip(1)
        .filter_map(|rest| rest.split_once('"'))
        .map(|(value, _)| value)
        .filter(|value| {
            value.len() == REVISION_LENGTH && value.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
        .collect()
}

/// Cuts on a character boundary and says where, so the model knows it holds part of an answer.
pub(crate) fn cut_reply(text: &str) -> (String, bool) {
    let revisions = revisions_in(text);
    let cap = if revisions.is_empty() {
        REPLY_CHAR_CAP
    } else {
        REVISION_REPLY_CHAR_CAP
    };
    let total = text.chars().count();
    if total <= cap {
        return (text.to_string(), false);
    }
    let advice = if revisions.is_empty() {
        "Ask for less, for example with a smaller limit."
    } else {
        "Its revisions were left out, because a revision stands for text you have seen in full. Ask for less, for example one node at a time."
    };
    let kept: String = revisions
        .iter()
        .fold(text.to_string(), |held, revision| {
            held.replace(revision, "left out")
        })
        .chars()
        .take(cap)
        .collect();
    (
        format!("{kept}\n[Atlas cut this reply at {cap} of {total} characters. {advice}]"),
        true,
    )
}

fn escaped(text: &str) -> String {
    let quoted = serde_json::to_string(text).unwrap_or_default();
    quoted
        .get(1..quoted.len().saturating_sub(1))
        .unwrap_or_default()
        .to_string()
}

impl Conversations {
    /// Answers one call. The order is the contract: the allowlist, the arguments, the vault, and
    /// only then a child.
    pub(crate) fn call(
        &self,
        program: impl FnOnce() -> Result<Program, String>,
        window: &str,
        conversation: &str,
        vault_path: &str,
        name: &str,
        arguments: &Value,
    ) -> Result<VaultAgentToolReply, String> {
        if !is_allowed(name) {
            return Err(coded("tool-not-allowed", name));
        }
        if !arguments.is_object() {
            return Err(coded("tool-arguments-invalid", name));
        }
        let vault = vault_root(vault_path)?;
        if bound_folders::reads_unopened_folder(&vault, name, arguments) {
            return Err(OUTSIDE_OPENED_FOLDERS.to_string());
        }
        let key = conversation_key(window, conversation);
        let slot = Arc::clone(lock(&self.children).entry(key.clone()).or_default());
        let mut held = lock(&slot.held);
        if held.as_ref().is_some_and(|child| child.vault() != vault) {
            // Another vault: the old child goes before a new one starts, and so do its replies
            // and the writes it held.
            *held = None;
            lock(&self.replies).remove(&key);
            lock(&self.held).remove(&key);
        }
        if held.is_none() {
            let started = ToolChild::start(&program()?, &vault)?;
            *lock(&slot.process) = Some(Arc::clone(&started.process));
            *held = Some(started);
        }
        let Some(child) = held.as_mut() else {
            return Err(coded("tools-unavailable", "no child"));
        };
        let result = match child.call(name, arguments) {
            Ok(result) => result,
            Err(error) => {
                // A child that did not answer, or whose pipe closed, is not asked again; one that
                // answered with a JSON-RPC error is still serving.
                if !error.starts_with("tools-refused") {
                    *held = None;
                }
                return Err(error);
            }
        };
        drop(held);
        let whole = reply_text(&result);
        let (text, _) = cut_reply(&whole);
        self.remember(&key, name, &text);
        Ok(VaultAgentToolReply {
            is_error: result.get("isError").and_then(Value::as_bool) == Some(true),
            wrote_nothing: says_nothing_was_written(&whole),
            text,
        })
    }

    fn remember(&self, key: &str, tool: &str, text: &str) {
        let mut replies = lock(&self.replies);
        let kept = replies.entry(key.to_string()).or_default();
        kept.push(RememberedReply {
            tool: tool.to_string(),
            escaped: escaped(text),
            chars: text.chars().count(),
            sha256: sha256_hex(text),
        });
        if kept.len() > REMEMBERED_REPLIES {
            let extra = kept.len() - REMEMBERED_REPLIES;
            kept.drain(..extra);
        }
    }

    /// Every remembered reply that `body` carries, once per distinct reply. Every vault's replies
    /// are searched: a body sent for another vault than its replies came from is still recorded.
    pub(crate) fn replies_in(&self, body: &str) -> Vec<AuditToolReply> {
        let replies = lock(&self.replies);
        let mut found: Vec<AuditToolReply> = Vec::new();
        for reply in replies.values().flatten() {
            // An empty reply carries nothing, and every body "contains" it.
            if reply.escaped.is_empty() || !body.contains(&reply.escaped) {
                continue;
            }
            if found
                .iter()
                .any(|seen| seen.sha256 == reply.sha256 && seen.tool == reply.tool)
            {
                continue;
            }
            found.push(AuditToolReply {
                tool: reply.tool.clone(),
                chars: reply.chars,
                sha256: reply.sha256.clone(),
            });
        }
        found
    }

    /// Keeps a write the turn held for the person's card; Apply sends exactly these arguments.
    pub(crate) fn hold(
        &self,
        window: &str,
        conversation: &str,
        vault: &Path,
        id: &str,
        name: &str,
        arguments: String,
    ) {
        lock(&self.held)
            .entry(conversation_key(window, conversation))
            .or_default()
            .push(HeldWrite {
                id: id.to_string(),
                name: name.to_string(),
                arguments,
                vault: vault.to_path_buf(),
            });
    }

    /// Drops the conversation's held writes: its next turn starts, and its card is gone.
    pub(crate) fn forget_held(&self, window: &str, conversation: &str) {
        lock(&self.held).remove(&conversation_key(window, conversation));
    }

    /// Sends one held write by its id, with the arguments that were held and nothing the caller
    /// names. The id is spent first, so it cannot be applied twice, even when the send fails.
    pub(crate) fn apply_held(
        &self,
        program: impl FnOnce() -> Result<Program, String>,
        window: &str,
        conversation: &str,
        vault_path: &str,
        held_id: &str,
    ) -> Result<VaultAgentToolReply, String> {
        let vault = vault_root(vault_path)?;
        let key = conversation_key(window, conversation);
        let write = {
            let mut held = lock(&self.held);
            let writes = held.get_mut(&key);
            let at = writes.as_ref().and_then(|writes| {
                writes
                    .iter()
                    .position(|write| write.id == held_id && write.vault == vault)
            });
            match (writes, at) {
                (Some(writes), Some(at)) => writes.remove(at),
                _ => return Err(coded("held-write-unknown", "")),
            }
        };
        let arguments: Value = serde_json::from_str(&write.arguments)
            .map_err(|_| coded("tool-arguments-invalid", &write.name))?;
        // The card reads this code; `call` answers the model with its own.
        if bound_folders::reads_unopened_folder(&vault, &write.name, &arguments) {
            return Err(coded("source-root-not-granted", &write.name));
        }
        let reply = self.call(
            program,
            window,
            conversation,
            vault_path,
            &write.name,
            &arguments,
        )?;
        if stopped_unexpectedly(&write.name, &reply) {
            return Err(coded("tools-ended", "the tool stopped unexpectedly"));
        }
        if reply.wrote_nothing && !reply.is_error {
            return Err(coded("tools-wrote-nothing", &write.name));
        }
        Ok(reply)
    }

    /// Ends a conversation: its child is killed, and its replies and held writes are forgotten.
    pub(crate) fn close(&self, window: &str, conversation: &str) {
        let key = conversation_key(window, conversation);
        let slot = lock(&self.children).remove(&key);
        if let Some(slot) = slot {
            slot.kill();
        }
        lock(&self.replies).remove(&key);
        lock(&self.held).remove(&key);
    }

    /// Ends every conversation of a window, or of every window.
    pub(crate) fn close_window(&self, window: Option<&str>) {
        let prefix = window.map(|label| format!("{label}\u{0}"));
        let owned = |key: &String| prefix.as_ref().is_none_or(|prefix| key.starts_with(prefix));
        let slots: Vec<_> = {
            let mut children = lock(&self.children);
            let keys: Vec<String> = children.keys().filter(|key| owned(key)).cloned().collect();
            keys.iter().filter_map(|key| children.remove(key)).collect()
        };
        for slot in slots {
            slot.kill();
        }
        lock(&self.replies).retain(|key, _| !owned(key));
        lock(&self.held).retain(|key, _| !owned(key));
    }

    #[cfg(test)]
    pub(crate) fn child_of(&self, window: &str, conversation: &str) -> Option<(PathBuf, u32)> {
        let slot = lock(&self.children)
            .get(&conversation_key(window, conversation))
            .cloned()?;
        let held = lock(&slot.held);
        held.as_ref()
            .map(|child| (child.vault().to_path_buf(), child.id()))
    }
}

static CONVERSATIONS: LazyLock<Conversations> = LazyLock::new(Conversations::default);

/// The app's conversations: the agent turn runs its tool calls here.
pub(crate) fn conversations() -> &'static Conversations {
    &CONVERSATIONS
}

/// The replies a request body about to leave carries; its audit line records them.
pub(crate) fn replies_sent_in(body: &str) -> Vec<AuditToolReply> {
    CONVERSATIONS.replies_in(body)
}

pub(crate) fn close_window(window: Option<&str>) {
    CONVERSATIONS.close_window(window);
}

/// The card's Apply: the held write named by `held_id` goes to the server as it was held. Its
/// reply's text crosses only when the server answered with an error, for the card to show.
#[tauri::command(async)]
pub async fn vault_agent_apply_held(
    window: tauri::WebviewWindow,
    vault_path: String,
    conversation_id: String,
    held_id: String,
    agent: Option<String>,
) -> Result<ApplyHeldReply, String> {
    let label = window.label().to_string();
    crate::blocking::run_blocking(move || {
        CONVERSATIONS
            .apply_held(
                || bundled_program(agent.as_deref()),
                &label,
                &conversation_id,
                &vault_path,
                &held_id,
            )
            .map(applied_reply)
    })
    .await
}

pub(crate) fn applied_reply(reply: VaultAgentToolReply) -> ApplyHeldReply {
    ApplyHeldReply {
        is_error: reply.is_error,
        text: if reply.is_error {
            reply.text
        } else {
            String::new()
        },
    }
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
#[tauri::command]
pub fn vault_agent_tools_close(window: tauri::WebviewWindow, conversation_id: String) {
    CONVERSATIONS.close(window.label(), &conversation_id);
}
