//! The runner's only way to the network. Every send first writes and syncs its audit line
//! (`llm_audit::reserve`), and the one function that sends, `send_logged`, takes that line by
//! value and records its end on every exit, so a send with no line does not compile. The scope on
//! the line is the runner's own count, never one the WebView declared; the key is read from the
//! key store for each send and leaves this module only inside the request's header.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use super::command::TurnControl;
use super::ordered_json::{self, Json};
use super::protocol::ProviderName;
use super::rounds::{Echo, Outbound, OutboundSend, SendFailure};
use crate::llm::chat::{
    AgentRoute, AuditScopeInput, CHAT_TIMEOUT, LOCAL_CHAT_TIMEOUT, LocalModelRefusal,
    RequestRefusal, SHOW_TIMEOUT, agent_draft, agent_outcome, agent_route,
    refuse_remote_local_model, verify_draft, verify_outcome,
};
use crate::llm::folder_side::FolderSide;
use crate::llm::host_of;
use crate::llm::http::{self, Answer, Call, Failure, Stop};
use crate::llm::verify::Target;
use crate::llm_audit::{self, AuditOutcome, AuditReservation, AuditToolRef, EndNotRecorded};

/// How often a send that waits for another send on its vault looks again.
const WAIT_POLL: Duration = Duration::from_millis(20);

/// Carries one call to its host. `line` is the call's audit line, already on disk: nothing can
/// ask for a send without holding one.
pub(super) trait Transport: Send + Sync {
    fn post(
        &self,
        line: &AuditReservation,
        call: &Call<'_>,
        stop: Stop<'_>,
    ) -> Result<Answer, Failure>;
}

/// The app's transport: `http::send`, which follows no redirect for a call with headers.
pub(super) struct Network;

// Called directly, `post` would skip the host and body checks; only `send_logged` calls a
// transport (`tests/door_scan.rs`).
impl Transport for Network {
    #[expect(
        clippy::disallowed_methods,
        reason = "the tree's one send; `send_logged` hands it a reserved line"
    )]
    fn post(
        &self,
        _line: &AuditReservation,
        call: &Call<'_>,
        stop: Stop<'_>,
    ) -> Result<Answer, Failure> {
        http::send(call, stop, None)
    }
}

/// Where a vendor's key is read, once for each send. `Err` is the store's failure code.
pub(super) trait Keys: Send + Sync {
    fn key(&self, provider: ProviderName) -> Result<String, String>;
}

/// The OS key store.
pub(super) struct Keychain;

impl Keys for Keychain {
    fn key(&self, provider: ProviderName) -> Result<String, String> {
        crate::secrets::read_secret(provider.word())
    }
}

/// What came back from one send, its status and text or why there was none, and whether its
/// line was finished: an answer whose line could not be finished is never read.
#[derive(Debug)]
pub(super) struct Sent {
    pub answer: Result<(u16, String), Failure>,
    /// `Err` when the end could not be recorded.
    pub closed: Result<(), EndNotRecorded>,
}

/// What a transport failure means for the turn.
fn transport_failure(failure: &Failure) -> SendFailure {
    match failure {
        Failure::Cancelled => SendFailure::Cancelled,
        Failure::HostNotFound | Failure::ConnectionRefused | Failure::Tls | Failure::Broken(_) => {
            SendFailure::Unreachable
        }
        Failure::TimedOut | Failure::Deadline => SendFailure::TimedOut,
        Failure::Invalid(_) | Failure::TooLarge => SendFailure::Failed(failure.coded()),
    }
}

fn unrecorded(why: &EndNotRecorded) -> SendFailure {
    SendFailure::AnswerUnrecorded(why.why().to_string())
}

/// What a request refused before it was built means for the turn.
fn refused(refusal: RequestRefusal) -> SendFailure {
    match refusal {
        RequestRefusal::ModelEmpty | RequestRefusal::ModelInvalid(_) => SendFailure::ModelInvalid,
        RequestRefusal::CloudModel => SendFailure::CloudModel,
        RequestRefusal::Refused(code) => SendFailure::Failed(code),
    }
}

/// The first characters of a key, by which an error that quotes any of it is never shown.
const KEY_PART_CHARS: usize = 8;

/// The outcome recorded for a status, a response length and a duration.
type LineOutcome = fn(Option<u16>, usize, u64) -> AuditOutcome;

/// The one function that sends. It takes the reserved line by value, so the line exists before
/// the first byte leaves, and it records what came back whatever happened.
fn send_logged(
    line: AuditReservation,
    call: &Call<'_>,
    transport: &dyn Transport,
    stop: Stop<'_>,
    outcome: LineOutcome,
) -> Sent {
    let started = Instant::now();
    // The line names the host and the bytes it was written for; any others are refused, and the
    // line says so.
    let logged = host_of(call.url) == line.host()
        && std::str::from_utf8(call.body.unwrap_or_default())
            .is_ok_and(|body| llm_audit::sha256_hex(body) == line.payload_sha256());
    let answer = if logged {
        transport
            .post(&line, call, stop)
            .map(|answer| (answer.status, answer.text()))
    } else {
        Err(Failure::Invalid("audit-line-mismatch".into()))
    };
    let duration_ms = llm_audit::elapsed_ms(started);
    let (status, response_chars) = match &answer {
        Ok((status, text)) => (Some(*status), text.chars().count()),
        Err(_) => (None, 0),
    };
    let closed = llm_audit::record_end(
        line,
        &outcome(status, response_chars, duration_ms),
        llm_audit::END_WAIT,
    );
    Sent { answer, closed }
}

static SENDING: LazyLock<(Mutex<HashSet<PathBuf>>, Condvar)> =
    LazyLock::new(|| (Mutex::new(HashSet::new()), Condvar::new()));

fn sending() -> MutexGuard<'static, HashSet<PathBuf>> {
    SENDING
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// One agent send at a time on a vault: a turn started right after Stop, or one in another
/// window, waits for the one in flight.
struct VaultSend(PathBuf);

impl VaultSend {
    fn wait(vault: &Path, control: &TurnControl) -> Option<Self> {
        let mut busy = sending();
        loop {
            if control.is_halted() {
                return None;
            }
            if busy.insert(vault.to_path_buf()) {
                return Some(Self(vault.to_path_buf()));
            }
            busy = SENDING
                .1
                .wait_timeout(busy, WAIT_POLL)
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .0;
        }
    }
}

impl Drop for VaultSend {
    fn drop(&mut self) {
        sending().remove(&self.0);
        SENDING.1.notify_all();
    }
}

/// How many times JSON inside a JSON string is read again looking for the key: a tool call's
/// `arguments` is one such level. Text that still reads as JSON below the last is taken as
/// repeating the key, since no check ran on it.
const KEY_DECODE_LEVELS: usize = 4;

/// Whether an answer repeats the key: in its bytes, or in a JSON string or name once decoded by
/// the reader the adapters use, where an escape would hide it from the bytes, and again in any
/// such string that is JSON itself. An answer that reader refuses is taken as repeating it: no
/// check ran. Linear in the body for each of the `KEY_DECODE_LEVELS`.
fn repeats_key(body: &str, key: Option<&str>) -> bool {
    fn holds(value: &Json, key: &str, level: usize) -> bool {
        match value {
            Json::String(text) => text.contains(key) || text_holds(text, key, level),
            Json::Array(items) => items.iter().any(|item| holds(item, key, level)),
            Json::Object(entries) => entries.iter().any(|(name, item)| {
                name.contains(key) || text_holds(name, key, level) || holds(item, key, level)
            }),
            Json::Null | Json::Bool(_) | Json::Number(_) => false,
        }
    }
    fn text_holds(text: &str, key: &str, level: usize) -> bool {
        match ordered_json::parse(text) {
            None | Some(Json::Null | Json::Bool(_) | Json::Number(_)) => false,
            Some(_) if level == KEY_DECODE_LEVELS => true,
            Some(inner) => holds(&inner, key, level + 1),
        }
    }
    let Some(key) = key.filter(|key| !key.is_empty()) else {
        return false;
    };
    body.contains(key) || ordered_json::parse(body).is_none_or(|value| holds(&value, key, 0))
}

/// The turn's sends: logged, stoppable, and only to the provider the turn names.
pub(super) struct LoggedOutbound<'a> {
    vault: &'a Path,
    provider: ProviderName,
    /// The local model's address; vendors' addresses are constants.
    base_url: Option<&'a str>,
    control: &'a TurnControl,
    transport: &'a dyn Transport,
    keys: &'a dyn Keys,
    folder_side: &'a dyn FolderSide,
}

impl<'a> LoggedOutbound<'a> {
    pub(super) fn new(
        vault: &'a Path,
        provider: ProviderName,
        base_url: Option<&'a str>,
        control: &'a TurnControl,
        transport: &'a dyn Transport,
        keys: &'a dyn Keys,
        folder_side: &'a dyn FolderSide,
    ) -> Self {
        LoggedOutbound {
            vault,
            provider,
            base_url,
            control,
            transport,
            keys,
            folder_side,
        }
    }

    /// A failure as the turn reads it: any failure once Stop was pressed is the stop.
    fn failed(&self, failure: SendFailure) -> SendFailure {
        if self.control.is_halted() {
            SendFailure::Cancelled
        } else {
            failure
        }
    }

    /// The model check of a local send, logged as a `verify` line like every request to a model
    /// server. Only the model's name goes out. A check whose end could not be written has left, so it
    /// is not told as blocked, though the question stays here.
    fn check_model(&self, url: &str, body: &str) -> Result<(u16, String), SendFailure> {
        let line = llm_audit::reserve(self.vault, verify_draft(url, body), llm_audit::START_WAIT)
            .map_err(|_| SendFailure::AuditBlocked)?;
        let headers = [("content-type".to_string(), "application/json".to_string())];
        let call = Call::post(url, body.as_bytes())
            .headers(&headers)
            .total(SHOW_TIMEOUT);
        let mut stopped = self.control.arm_send();
        let sent = send_logged(
            line,
            &call,
            self.transport,
            Stop::Signal(&mut stopped),
            verify_outcome,
        );
        match sent {
            Sent {
                answer: Ok(answer),
                closed: Ok(()),
            } => Ok(answer),
            Sent {
                answer: Err(failure),
                ..
            } => Err(transport_failure(&failure)),
            Sent {
                closed: Err(why), ..
            } => Err(unrecorded(&why)),
        }
    }

    fn send_local(&self, send: &OutboundSend<'_>) -> Result<Echo, SendFailure> {
        let base_url = self.base_url.unwrap_or_default();
        // The name is checked before the runner is asked anything about it.
        let route = agent_route(
            ProviderName::Local,
            send.model,
            &Target::Address { base_url },
        )
        .map_err(|refusal| self.failed(refused(refusal)))?;
        refuse_remote_local_model(base_url, send.model, |url, body| {
            self.check_model(url, body)
        })
        .map_err(|refusal| {
            self.failed(match refusal {
                LocalModelRefusal::Address(code) => SendFailure::Failed(code),
                LocalModelRefusal::CloudModel => SendFailure::CloudModel,
                LocalModelRefusal::Unconfirmed => SendFailure::CloudModelUnconfirmed,
                LocalModelRefusal::Check(failure) => failure,
            })
        })?;
        self.send_agent(ProviderName::Local, &route, send, LOCAL_CHAT_TIMEOUT, None)
    }

    fn send_vendor(
        &self,
        provider: ProviderName,
        send: &OutboundSend<'_>,
    ) -> Result<Echo, SendFailure> {
        // Today the store answers one code for no key, a denied prompt and a locked store alike.
        let key = self
            .keys
            .key(provider)
            .map_err(|_| self.failed(SendFailure::KeyUnreadable))?;
        let route = agent_route(provider, send.model, &Target::Vendor { secret: &key })
            .map_err(|refusal| self.failed(refused(refusal)))?;
        self.send_agent(provider, &route, send, CHAT_TIMEOUT, Some(&key))
    }

    fn send_agent(
        &self,
        provider: ProviderName,
        route: &AgentRoute,
        send: &OutboundSend<'_>,
        timeout: Duration,
        key: Option<&str>,
    ) -> Result<Echo, SendFailure> {
        let scope = AuditScopeInput {
            nodes: send.scope.nodes.clone(),
            prompt_chars: send.scope.prompt_chars,
            vault_chars: send.scope.vault_chars,
            tools: send
                .scope
                .tools
                .iter()
                .map(|tool| AuditToolRef {
                    name: tool.name.clone(),
                    target: tool.target.clone(),
                })
                .collect(),
        };
        let draft = agent_draft(
            provider,
            route,
            Some(send.question),
            scope,
            send.body,
            self.folder_side,
        );
        let line = llm_audit::reserve(self.vault, draft, llm_audit::START_WAIT)
            .map_err(|_| SendFailure::AuditBlocked)?;
        let call = Call::post(&route.url, send.body.as_bytes())
            .headers(&route.headers)
            .total(timeout);
        let mut stopped = self.control.arm_send();
        let exchange = send_logged(
            line,
            &call,
            self.transport,
            Stop::Signal(&mut stopped),
            agent_outcome,
        );
        match exchange {
            Sent {
                answer: Ok((status, body)),
                closed: Ok(()),
            } => {
                let key_part = key.map(|key| {
                    let end = key
                        .char_indices()
                        .nth(KEY_PART_CHARS)
                        .map_or(key.len(), |(at, _)| at);
                    &key[..end]
                });
                Ok(Echo {
                    status,
                    key_echoed: repeats_key(&body, key),
                    mentions_key: repeats_key(&body, key_part),
                    body,
                })
            }
            // The provider answered, so it was reached: the record is what failed.
            Sent {
                answer: Ok(_),
                closed: Err(why),
            } => Err(self.failed(unrecorded(&why))),
            // With no answer the request's own failure is what the person can act on.
            Sent {
                answer: Err(failure),
                ..
            } => Err(self.failed(transport_failure(&failure))),
        }
    }
}

impl Outbound for LoggedOutbound<'_> {
    fn send(&mut self, send: &OutboundSend<'_>) -> Result<Echo, SendFailure> {
        let Some(_sending) = VaultSend::wait(self.vault, self.control) else {
            return Err(SendFailure::Cancelled);
        };
        match self.provider {
            ProviderName::Local => self.send_local(send),
            vendor @ (ProviderName::Anthropic | ProviderName::Openai | ProviderName::Gemini) => {
                self.send_vendor(vendor, send)
            }
        }
    }
}

/// `send_logged` is the door: it can be called only with a reserved line, by value.
#[cfg(test)]
pub(super) const SEND_LOGGED: fn(
    AuditReservation,
    &Call<'_>,
    &dyn Transport,
    Stop<'_>,
    LineOutcome,
) -> Sent = send_logged;
