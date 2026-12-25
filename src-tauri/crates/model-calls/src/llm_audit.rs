// LLM call audit log in the vault's `.ontology-atlas/llm-audit.jsonl`. Log before
// send: if `reserve()` cannot sync a line, the caller sends nothing. The log is only
// added to: `record_end` writes how the request ended as a line of its own that names
// the request's `id`. Response bodies are never recorded.
// Rust writes it because Rust sends, or a front-end bug could send without a record.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use atlas_contract::coded_error::coded;

mod log_file;
#[cfg(any(test, feature = "test-hooks"))]
pub mod test_hooks;
#[cfg(test)]
pub(crate) mod tests;

use log_file::{LockedLog, canonical_vault_dir, ensure_open_log_is_at, open_audit_file};

const SIDECAR_DIR: &str = ".ontology-atlas";
const AUDIT_FILE: &str = "llm-audit.jsonl";

/// How long a request waits for the log before it is refused, unsent. A writer of this build holds it
/// for one synced line; one up to 2.17.13 holds it until its own request is answered.
pub const START_WAIT: Duration = Duration::from_secs(2);
/// How long the end of a request waits, where nobody was promised an answer sooner.
pub(crate) const END_WAIT: Duration = Duration::from_secs(15);

/// What left the vault and how much; connection checks are all 0.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditScope {
    pub nodes: Vec<String>,
    pub prompt_chars: usize,
    pub vault_chars: usize,
}

/// Name and target only: arguments may carry vault text. Additive and absent on
/// connection-check lines, so lines already on disk keep their shape.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditToolRef {
    pub name: String,
    pub target: String,
}

/// A tool reply of the API-key agent that the request body carries, found by the app in the body
/// itself rather than declared by the WebView (`vault_agent_tools`). Its text is never recorded.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditToolReply {
    pub tool: String,
    pub chars: usize,
    pub sha256: String,
}

/// Why a request was made. A new one is read as a question by a build that does not know it, so it
/// does not raise `v`; `vault_records::sent` reads them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AuditPurpose {
    /// A check of a key, an address or a model.
    Verify,
    /// The agent's turn, and any other question to a model.
    Agent,
    Judgment,
    EmbedBuild,
    EmbedQuery,
    ModelDownload,
}

/// How a request ended. A build that does not know the word says the end is not recorded.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AuditEnd {
    Ok,
    /// The other side refused the key.
    Denied,
    Error,
    /// The app refused it after its line was written: nothing left this computer.
    NotSent,
}

/// Committed before transmission; this and an `id` are the whole line of a request.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditDraft {
    pub v: u8,
    pub at: String,
    pub provider: String,
    /// Where vault content went. Additive so `v` stays 1: raising it would make lines
    /// already on user disks unreadable.
    pub host: String,
    pub model: Option<String>,
    pub purpose: AuditPurpose,
    /// Only the user's own words; `null` for connection checks.
    pub question: Option<String>,
    pub scope: AuditScope,
    /// Absent on connection-check lines.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tools: Option<Vec<AuditToolRef>>,
    /// Absent when the body carries no tool reply.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tool_replies: Vec<AuditToolReply>,
    /// Lets a person check the payload matches the preview.
    pub payload_sha256: String,
    /// Absent on every line but an embedding run's two lines.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub embed: Option<AuditEmbedRun>,
    /// Absent on every line but a model download's two lines.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download: Option<AuditDownload>,
}

/// A model download sends a model name, never folder content; one line opens it
/// before the request and a second with the same `run` closes it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditDownload {
    pub run: String,
    /// `start` or `close`.
    pub phase: String,
    /// `ollama-pull` (the runner fetches from its own registry) or `hugging-face`.
    pub source: String,
    /// The pinned commit, or the largest layer digest Ollama reported.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bytes: Option<u64>,
    /// `complete`, `stopped` or `failed`; absent on the start line.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended: Option<String>,
    /// On the close line: every host the download asked, in order, the redirect hosts
    /// that served the bytes included. `host` stays the first one asked.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub hosts: Vec<String>,
}

/// An embedding run sends thousands of requests, so one line opens it before the
/// first and a second line with the same `run` closes it; `flock` cannot be held
/// for an hour.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEmbedRun {
    pub run: String,
    /// `start` or `close`.
    pub phase: String,
    pub files_planned: usize,
    pub passages_planned: usize,
    pub chars_planned: usize,
    pub passages_sent: usize,
    pub chars_sent: usize,
    /// `complete`, `stopped` or `failed`; absent on the start line.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditOutcome {
    pub outcome: AuditEnd,
    pub http_status: Option<u16>,
    pub response_chars: usize,
    pub duration_ms: u64,
}

impl AuditOutcome {
    pub(crate) fn not_sent() -> Self {
        Self {
            outcome: AuditEnd::NotSent,
            http_status: None,
            response_chars: 0,
            duration_ms: 0,
        }
    }
}

/// `duration_ms` of a send begun at `started`, in whole milliseconds.
pub(crate) fn elapsed_ms(started: Instant) -> u64 {
    u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX)
}

/// A request whose line is on disk, so it may be sent. Nothing is held while it is under way.
#[derive(Debug)]
pub struct AuditReservation {
    /// The real path of the folder the line is in.
    vault: PathBuf,
    id: String,
    host: String,
    payload_sha256: String,
}

impl AuditReservation {
    /// The SHA-256 of the request this line records, as written to disk before the send.
    pub fn payload_sha256(&self) -> &str {
        &self.payload_sha256
    }

    /// The host this line says the request goes to.
    pub fn host(&self) -> &str {
        &self.host
    }
}

/// `flatten` keeps declaration order, which is the human reading order.
#[derive(Debug, Serialize)]
struct RequestLine<'a> {
    #[serde(flatten)]
    draft: &'a AuditDraft,
    id: &'a str,
}

/// The host again, so an end whose request's line was taken away still says where that went. No
/// `provider`: a build up to 2.17.13 passes over a line without one, so it shows the request once.
#[derive(Debug, Serialize)]
struct EndLine<'a> {
    v: u8,
    at: String,
    closes: &'a str,
    host: &'a str,
    #[serde(flatten)]
    outcome: &'a AuditOutcome,
}

/// One end of a run of many requests, which its own `run` ties to the other.
#[derive(Debug, Serialize)]
struct RunLine<'a> {
    #[serde(flatten)]
    draft: &'a AuditDraft,
    #[serde(flatten)]
    outcome: Option<&'a AuditOutcome>,
}

pub fn audit_log_path(vault_dir: &Path) -> PathBuf {
    vault_dir.join(SIDECAR_DIR).join(AUDIT_FILE)
}

/// A connection check hashes the empty string: proof that 0 bytes were sent.
pub fn sha256_hex(payload: &str) -> String {
    confined_files::hex_digest(&Sha256::digest(payload.as_bytes()))
}

/// Same ISO-8601 shape as `activity.jsonl`.
pub fn now_iso() -> String {
    let since_epoch = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    iso_time::to_iso_string(i64::try_from(since_epoch.as_millis()).unwrap_or(i64::MAX))
}

/// On failure the caller must send nothing.
/// Call only from `(async)` commands: the fsync and the wait must stay off the macOS main thread.
pub fn reserve(
    vault_dir: &Path,
    draft: AuditDraft,
    wait: Duration,
) -> Result<AuditReservation, String> {
    let vault = canonical_vault_dir(vault_dir)?;
    let id = uuid::Uuid::new_v4().to_string();
    append(
        &vault,
        &RequestLine {
            draft: &draft,
            id: &id,
        },
        wait,
    )?;
    Ok(AuditReservation {
        vault,
        id,
        host: draft.host,
        payload_sha256: draft.payload_sha256,
    })
}

/// The end of a request that was sent is not in the log. The codes of a log that cannot be written say
/// that nothing was sent, so this one has its own, and theirs is its detail.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EndNotRecorded(String);

impl EndNotRecorded {
    /// The code of what the log refused.
    pub fn why(&self) -> &str {
        self.0.split(':').next().unwrap_or_default()
    }
}

impl std::fmt::Display for EndNotRecorded {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&coded("audit-end-failed", &self.0))
    }
}

impl From<EndNotRecorded> for String {
    fn from(failure: EndNotRecorded) -> Self {
        failure.to_string()
    }
}

/// Writes how a sent request ended. Until then, and for good if this fails, the request is listed
/// without an outcome.
pub fn record_end(
    reservation: AuditReservation,
    outcome: &AuditOutcome,
    wait: Duration,
) -> Result<(), EndNotRecorded> {
    let AuditReservation {
        vault, id, host, ..
    } = reservation;
    let line = EndLine {
        v: 1,
        at: now_iso(),
        closes: &id,
        host: &host,
        outcome,
    };
    append(&vault, &line, wait).map_err(EndNotRecorded)
}

/// Writes the start of a run. On failure the caller must send nothing.
pub(crate) fn record_run_start(
    vault_dir: &Path,
    draft: &AuditDraft,
    wait: Duration,
) -> Result<(), String> {
    let line = RunLine {
        draft,
        outcome: None,
    };
    append(&canonical_vault_dir(vault_dir)?, &line, wait)
}

/// Writes how a run ended.
pub(crate) fn record_run_end(
    vault_dir: &Path,
    draft: &AuditDraft,
    outcome: &AuditOutcome,
    wait: Duration,
) -> Result<(), EndNotRecorded> {
    let line = RunLine {
        draft,
        outcome: Some(outcome),
    };
    canonical_vault_dir(vault_dir)
        .and_then(|vault| append(&vault, &line, wait))
        .map_err(EndNotRecorded)
}

/// Adds one whole line and syncs it, so what it records holds across a crash.
fn append(vault: &Path, line: &impl Serialize, wait: Duration) -> Result<(), String> {
    let failed = |err: std::io::Error| coded("audit-log-write-failed", err);
    let mut line = serde_json::to_vec(line).map_err(|err| coded("audit-log-write-failed", err))?;
    line.push(b'\n');
    let (path, file) = open_audit_file(vault, wait)?;
    let mut file = LockedLog(file);
    ensure_open_log_is_at(&path, &file)?;
    if ends_mid_line(&mut file).map_err(failed)? {
        line.insert(0, b'\n');
    }
    add_or_leave(&mut file, |file| file.write_all(&line)).map_err(failed)?;
    file.sync_all().map_err(failed)?;
    ensure_open_log_is_at(&path, &file)
}

/// A crash can leave the last line without its end. The next line must not become part of it.
fn ends_mid_line(file: &mut std::fs::File) -> std::io::Result<bool> {
    if file.metadata()?.len() == 0 {
        return Ok(false);
    }
    let mut last = [0];
    file.seek(SeekFrom::End(-1))?;
    file.read_exact(&mut last)?;
    Ok(last != *b"\n")
}

/// Takes back what a full disk let in of a line: a build up to 2.17.13 adds its next request to
/// whatever the file ends with, and would lose it to a part of one.
fn add_or_leave(
    file: &mut std::fs::File,
    add: impl FnOnce(&mut std::fs::File) -> std::io::Result<()>,
) -> std::io::Result<()> {
    let before = file.metadata()?.len();
    add(file).inspect_err(|_| {
        // One that fails too leaves a cut line, which the next line of this build ends.
        let _ = file.set_len(before).and_then(|()| file.sync_all());
    })
}
