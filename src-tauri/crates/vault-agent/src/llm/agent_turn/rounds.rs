//! One turn's rounds under a cap: compose, send, read, review, run the tool calls, and wrap up
//! once with no tools when the cap is reached. The turn reaches the world only through four
//! traits, so a test runs it over in-memory fakes and the app over the real send, server and gate.

use std::sync::atomic::{AtomicBool, Ordering};

use super::citation::extract_citations;
use super::next_step::split_next_step;
use super::notice::{answered_error, failure_code, send_failure_error, shown_message};
use super::ordered_json::Json;
use super::protocol::{
    AgentTurnEvent, AgentTurnEventBody, AgentTurnRequest, NoticeCode, ToolArgs, TurnErrorCode,
};
use super::provider::{
    Adapter, AgentTool, NormalizedResponse, NormalizedStop, Retry, Review, ToolResultPayload,
    TurnAssembly, WireExchange,
};
use super::scope::{ScopeCount, SendScope, counted_chars};
use super::tool_branches::{
    CallEnd, CallPorts, GateAnswer, GateQuestion, HeldWrite, ServerReply, ToolBranches,
    ToolExecution, failed_execution, naming_its_folder,
};

/// Requests an ordinary turn may send, the closing one without tools included, so the screen can
/// name it: the structural ceiling on autonomous runaway.
pub(crate) const AGENT_ROUND_CAP: u32 = 7;
/// The same for a Build from code turn: a survey, the concepts, the relations, a check, the
/// binding and the finalize each need at least one. 24 x 16 calls stays below the bridge's 512.
pub(crate) const CONSTRUCTION_ROUND_CAP: u32 = 24;
/// Tool calls one round may make; the rest are answered without running.
pub(crate) const AGENT_TOOL_CALLS_PER_ROUND: usize = 16;
/// Folder characters after which an ordinary turn stops reading: once a round's reads pass it, the
/// model is asked once more, with no tools, to answer from what it has read.
pub(crate) const AGENT_TURN_VAULT_CHAR_CAP: usize = 40_000;
/// The same for a Build from code turn: every round may carry a full reply, and what was read
/// stays about half of a 200,000-token window, since each request sends all of it again.
pub(crate) const CONSTRUCTION_VAULT_CHAR_CAP: usize = 400_000;

/// One send of one body, with the scope its audit line declares.
pub(crate) struct OutboundSend<'a> {
    pub body: &'a str,
    pub scope: &'a SendScope,
    pub model: &'a str,
    pub question: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Echo {
    pub status: u16,
    pub body: String,
    /// The answer repeats the key, as written or inside a decoded string: none of it is read.
    pub key_echoed: bool,
    /// The answer holds the key's first characters somewhere: no part of an error is shown.
    pub mentions_key: bool,
}

/// Why a send brought back no answer the turn can read. Each failure names its cause where it
/// happens; the turn's error code is chosen from it (`notice::send_failure_error`), never from
/// a message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum SendFailure {
    /// Stop dropped the request.
    Cancelled,
    /// Nothing was sent: the key store gave no key.
    KeyUnreadable,
    /// Nothing was sent: the model name is empty or holds characters its place does not allow.
    ModelInvalid,
    /// Nothing was sent: the model runs on the local runner's servers.
    CloudModel,
    /// Nothing was sent: the runner did not confirm that the model runs on this computer.
    CloudModelUnconfirmed,
    /// Nothing was sent: the audit line could not be written.
    AuditBlocked,
    /// Sent, and the host was never reached or the exchange broke off.
    Unreachable,
    /// Sent, and no answer came within the limit.
    TimedOut,
    /// The provider answered, and the audit line could not be finished: the leading code of why.
    AnswerUnrecorded(String),
    /// Any other failure, as its `<code>: <detail>`: a request the client refused to build, or an
    /// answer over the size limit.
    Failed(String),
}

/// The only way the turn reaches a provider: one logged send at a time.
pub(crate) trait Outbound {
    fn send(&mut self, send: &OutboundSend<'_>) -> Result<Echo, SendFailure>;
}

/// The tool server of this conversation.
pub(crate) trait Server {
    fn tools(&self) -> Vec<AgentTool>;
    /// `Err` carries the failure text; only its leading code reaches the model.
    fn call(&mut self, name: &str, args: &Json) -> Result<ServerReply, String>;
    /// The code folder a connection of `project` means when it names none; `None` when no folder
    /// is certain.
    fn folder_to_connect(&self, project: Option<&str>) -> Option<String>;
}

/// Says something to the panel, in its place among the turn's events.
pub(crate) type Tell<'a> = dyn FnMut(AgentTurnEventBody) + 'a;

/// What each gated call may do.
pub(crate) trait Gate {
    /// Before the model hears the question.
    fn open(&mut self, _tell: &mut Tell<'_>) {}
    /// `None` means the turn was cancelled while it waited; no answer is ever taken as "apply".
    fn ask(&mut self, question: &GateQuestion<'_>, tell: &mut Tell<'_>) -> Option<GateAnswer>;
    /// The call last asked about is over.
    fn landed(&mut self) {}
}

pub(crate) trait Sink {
    fn emit(&mut self, event: AgentTurnEvent);
}

/// Stop, a reload or a closed window; checked between steps.
#[derive(Debug, Default)]
pub(crate) struct StopFlag(AtomicBool);

impl StopFlag {
    pub(crate) fn request(&self) {
        self.0.store(true, Ordering::SeqCst);
    }

    pub(crate) fn is_requested(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

/// What a finished turn read, for the proposals it may lead to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TurnSummary {
    pub read_slugs: Vec<String>,
}

pub(crate) struct Ports<'a, O, S, G, K> {
    pub outbound: &'a mut O,
    pub server: &'a mut S,
    pub gate: &'a mut G,
    pub sink: &'a mut K,
}

fn to_u32(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

struct Events<'a, K> {
    sink: &'a mut K,
    seq: u32,
}

impl<K: Sink> Events<'_, K> {
    fn emit(&mut self, body: AgentTurnEventBody) {
        self.seq += 1;
        self.sink.emit(AgentTurnEvent {
            seq: self.seq,
            body,
        });
    }
}

/// The tool-call surroundings for one call: server and gate, and the held write's event.
struct CallSite<'a, 'b, S, G, K> {
    server: &'a mut S,
    gate: &'a mut G,
    events: &'a mut Events<'b, K>,
}

impl<S: Server, G: Gate, K: Sink> CallPorts for CallSite<'_, '_, S, G, K> {
    fn call_server(&mut self, name: &str, args: &Json) -> Result<ServerReply, String> {
        self.server.call(name, args)
    }

    fn ask_gate(&mut self, question: &GateQuestion<'_>) -> Option<GateAnswer> {
        self.events.emit(AgentTurnEventBody::ToolCall {
            call_id: question.call_id.to_string(),
            name: question.name.to_string(),
            args: ToolArgs(question.args.clone()),
            gate: Some(question.gate),
            previews: question.previews,
        });
        self.gate.ask(question, &mut |body| self.events.emit(body))
    }

    fn hold(&mut self, call_id: &str, held: HeldWrite) {
        self.events.emit(AgentTurnEventBody::WriteHeld {
            held_id: held.held_id,
            call_id: call_id.to_string(),
            name: held.name,
            args: ToolArgs(held.args),
            shown: held.shown,
            shown_kind: held.shown_kind,
        });
    }
}

struct Totals {
    rounds: u32,
    sent_chars: usize,
    audit_count: u32,
}

impl Totals {
    fn sent_event(&self) -> AgentTurnEventBody {
        AgentTurnEventBody::Sent {
            rounds_used: self.rounds,
            sent_chars: to_u32(self.sent_chars),
            audit_count: self.audit_count,
        }
    }
}

/// What every send of the turn shares: where it goes and for which model and question.
struct Sender<'a, O> {
    outbound: &'a mut O,
    adapter: Adapter,
    model: &'a str,
    question: &'a str,
}

/// How a round's send ended the turn.
enum RoundEnd {
    Cancelled,
    Failed {
        code: TurnErrorCode,
        detail: Option<String>,
    },
}

impl RoundEnd {
    fn event(self) -> AgentTurnEventBody {
        match self {
            Self::Cancelled => AgentTurnEventBody::Cancelled,
            Self::Failed { code, detail } => AgentTurnEventBody::Error { code, detail },
        }
    }
}

/// Sends one round and reads its answer; `Err` is how the turn ends. A round counts
/// once its answer arrived, whatever the answer says.
fn send_round<O: Outbound, K: Sink>(
    sender: &mut Sender<'_, O>,
    assembly: &TurnAssembly<'_>,
    count: &ScopeCount,
    totals: &mut Totals,
    events: &mut Events<'_, K>,
    stop: &StopFlag,
) -> Result<NormalizedResponse, RoundEnd> {
    let body = sender.adapter.build_body(assembly);
    let scope = count.for_body(&body);
    let echo = sender.outbound.send(&OutboundSend {
        body: &body,
        scope: &scope,
        model: sender.model,
        question: sender.question,
    });
    let echo = match echo {
        Ok(echo) => echo,
        Err(_) if stop.is_requested() => return Err(RoundEnd::Cancelled),
        Err(failure) => {
            return Err(match send_failure_error(&failure) {
                Some((code, detail)) => RoundEnd::Failed { code, detail },
                None => RoundEnd::Cancelled,
            });
        }
    };
    totals.rounds += 1;
    totals.sent_chars += counted_chars(&body);
    totals.audit_count += 1;
    events.emit(totals.sent_event());
    if stop.is_requested() {
        return Err(RoundEnd::Cancelled);
    }
    if !(200..300).contains(&echo.status) {
        let (code, detail) = answered_error(echo.status, &echo.body, echo.mentions_key);
        return Err(RoundEnd::Failed { code, detail });
    }
    if echo.key_echoed {
        return Err(RoundEnd::Failed {
            code: TurnErrorCode::Failed,
            detail: None,
        });
    }
    let parsed = sender.adapter.parse_response(&echo.body);
    match parsed.stop {
        NormalizedStop::Refusal => Err(RoundEnd::Failed {
            code: TurnErrorCode::ProviderRefused,
            detail: parsed.error_message.filter(|message| !message.is_empty()),
        }),
        NormalizedStop::Error => Err(RoundEnd::Failed {
            code: TurnErrorCode::Failed,
            detail: parsed.error_message.filter(|message| !message.is_empty()),
        }),
        _ => Ok(parsed),
    }
}

/// The error for an answer that stopped for a reason the turn does not know and has nothing to
/// show: neither words nor a call. `None` for any other answer.
fn stopped_with_nothing(parsed: &NormalizedResponse) -> Option<AgentTurnEventBody> {
    let NormalizedStop::Other(reason) = &parsed.stop else {
        return None;
    };
    (parsed.tool_calls.is_empty() && super::js_text::trim(&parsed.text).is_empty()).then(|| {
        AgentTurnEventBody::Error {
            code: TurnErrorCode::ModelStopped,
            detail: reason.as_deref().and_then(shown_message),
        }
    })
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Runs one turn to its terminal event: `done`, `cancelled` or `error`.
pub(crate) fn run_turn<O: Outbound, S: Server, G: Gate, K: Sink>(
    request: &AgentTurnRequest,
    ports: Ports<'_, O, S, G, K>,
    stop: &StopFlag,
) -> TurnSummary {
    let Ports {
        outbound,
        server,
        gate,
        sink,
    } = ports;
    let mut events = Events { sink, seq: 0 };
    let adapter = Adapter::for_turn(request.provider, request.construction);
    let model = adapter.model(request.model.as_deref());
    let (round_cap, folder_budget) = if request.construction {
        (CONSTRUCTION_ROUND_CAP, CONSTRUCTION_VAULT_CHAR_CAP)
    } else {
        (AGENT_ROUND_CAP, AGENT_TURN_VAULT_CHAR_CAP)
    };
    if !stop.is_requested() {
        gate.open(&mut |body| events.emit(body));
    }
    let tools = server.tools();
    let mut sender = Sender {
        outbound,
        adapter,
        model: &model,
        question: &request.question,
    };
    let mut branches = ToolBranches::new(&tools);
    let mut exchanges: Vec<WireExchange> = Vec::new();
    let mut count = ScopeCount::default();
    let mut totals = Totals {
        rounds: 0,
        sent_chars: 0,
        audit_count: 0,
    };

    let summary = |count: &ScopeCount| TurnSummary {
        read_slugs: count.read_slugs().to_vec(),
    };
    macro_rules! finish {
        ($body:expr) => {{
            events.emit($body);
            return summary(&count);
        }};
    }
    let text_event = |text: &str, count: &ScopeCount| {
        // The next-step line comes off first, or citation checks draw it as a paragraph.
        let split = split_next_step(text);
        let cited = extract_citations(&split.body, count.read_slugs());
        AgentTurnEventBody::Text {
            paragraphs: cited.paragraphs,
            grounding: cited.grounding,
            sources: count.read_slugs().to_vec(),
            next_step: split.next_step,
        }
    };

    // The last request is kept for the closing one below.
    while totals.rounds + 1 < round_cap {
        if stop.is_requested() {
            finish!(AgentTurnEventBody::Cancelled);
        }
        let assembly = TurnAssembly {
            model: &model,
            system: &request.system,
            user_text: &request.question,
            screen_context_block: &request.screen_context_block,
            exchanges: &exchanges,
            tools: &tools,
        };
        let parsed = match send_round(
            &mut sender,
            &assembly,
            &count,
            &mut totals,
            &mut events,
            stop,
        ) {
            Ok(parsed) => parsed,
            Err(end) => finish!(end.event()),
        };
        match adapter.review(&assembly, &parsed) {
            Review::Accept => {}
            Review::Retry {
                expected_tool,
                message,
            } => {
                exchanges.push(WireExchange {
                    assistant: parsed.raw,
                    tool_results: Vec::new(),
                    retry: Some(Retry {
                        expected_tool,
                        instruction: message,
                    }),
                });
                continue;
            }
            Review::Fail { message, .. } => {
                let called_none = parsed.tool_calls.is_empty()
                    && exchanges
                        .iter()
                        .all(|exchange| exchange.tool_results.is_empty());
                finish!(AgentTurnEventBody::Error {
                    code: if called_none {
                        TurnErrorCode::ModelWithoutTools
                    } else {
                        TurnErrorCode::Failed
                    },
                    detail: Some(message),
                })
            }
        }

        // A reply cut at the output limit is shown as cut, and a call it holds never runs: its
        // arguments may be cut too.
        if parsed.stop == NormalizedStop::Length {
            if !super::js_text::trim(&parsed.text).is_empty() {
                events.emit(text_event(&parsed.text, &count));
            }
            events.emit(AgentTurnEventBody::Notice {
                code: NoticeCode::OutputLimit,
                round: totals.rounds,
                cap: round_cap,
            });
            finish!(AgentTurnEventBody::Done);
        }
        if let Some(error) = stopped_with_nothing(&parsed) {
            finish!(error);
        }
        if parsed.tool_calls.is_empty() {
            events.emit(text_event(&parsed.text, &count));
            // A turn that never called a tool says so, as the cap does; a finish after tools does not.
            if !count.has_calls() {
                events.emit(AgentTurnEventBody::Notice {
                    code: NoticeCode::NoToolCall,
                    round: totals.rounds,
                    cap: round_cap,
                });
            }
            finish!(AgentTurnEventBody::Done);
        }
        if !super::js_text::trim(&parsed.text).is_empty() {
            events.emit(text_event(&parsed.text, &count));
        }

        let mut results = Vec::new();
        // Calls run one after another so the rows show what went out when.
        for (index, call) in parsed.tool_calls.iter().enumerate() {
            if stop.is_requested() {
                break;
            }
            let call = naming_its_folder(call, |project| server.folder_to_connect(project));
            let execution: ToolExecution = if index >= AGENT_TOOL_CALLS_PER_ROUND {
                failed_execution(&call.name, "too_many_tool_calls_this_round")
            } else {
                let mut site = CallSite {
                    server: &mut *server,
                    gate: &mut *gate,
                    events: &mut events,
                };
                let end = branches.run(&call, &mut site);
                gate.landed();
                match end {
                    CallEnd::Done(execution) => execution,
                    CallEnd::Failed(message) => failed_execution(
                        &call.name,
                        failure_code(&message).unwrap_or("tool_call_failed"),
                    ),
                    CallEnd::Cancelled => finish!(AgentTurnEventBody::Cancelled),
                }
            };
            events.emit(AgentTurnEventBody::ToolResult {
                call_id: call.id.clone(),
                name: call.name.clone(),
                args: ToolArgs(call.args.clone()),
                target: execution.target.clone(),
                sent_chars: to_u32(counted_chars(&execution.content)),
                outcome: execution.outcome,
                summary: execution.summary.clone(),
                applied: execution.applied,
            });
            count.note_call(
                &call.name,
                &execution.target,
                &execution.read_slugs,
                execution.vault_chars,
            );
            results.push(ToolResultPayload {
                id: call.id.clone(),
                name: call.name.clone(),
                content: execution.content,
                is_error: execution.is_error,
            });
        }
        exchanges.push(WireExchange {
            assistant: parsed.raw,
            tool_results: results,
            retry: None,
        });
        if stop.is_requested() {
            finish!(AgentTurnEventBody::Cancelled);
        }
        // Past the folder budget the turn reads no more, and answers from what it has read.
        if count.vault_chars() > folder_budget {
            break;
        }
    }

    // A cap is reached: ask once more, with no tools, for a wrap-up.
    if !stop.is_requested() {
        let assembly = TurnAssembly {
            model: &model,
            system: &request.system,
            user_text: &request.question,
            screen_context_block: &request.screen_context_block,
            exchanges: &exchanges,
            tools: &[],
        };
        // The wrap-up is a round like any other: counted, and its failures end the turn the same
        // way, so a blocked or refused wrap-up shows its notice.
        let parsed = match send_round(
            &mut sender,
            &assembly,
            &count,
            &mut totals,
            &mut events,
            stop,
        ) {
            Ok(parsed) => parsed,
            Err(end) => finish!(end.event()),
        };
        match adapter.review(&assembly, &parsed) {
            Review::Accept => {}
            Review::Retry { message, .. } | Review::Fail { message, .. } => {
                finish!(AgentTurnEventBody::Error {
                    code: TurnErrorCode::Failed,
                    detail: Some(message),
                })
            }
        }
        if let Some(error) = stopped_with_nothing(&parsed) {
            finish!(error);
        }
        if !super::js_text::trim(&parsed.text).is_empty() {
            events.emit(text_event(&parsed.text, &count));
        }
        if parsed.stop == NormalizedStop::Length {
            events.emit(AgentTurnEventBody::Notice {
                code: NoticeCode::OutputLimit,
                round: totals.rounds,
                cap: round_cap,
            });
        }
    }
    if stop.is_requested() {
        finish!(AgentTurnEventBody::Cancelled);
    }
    events.emit(AgentTurnEventBody::Notice {
        code: NoticeCode::RoundCap,
        round: totals.rounds,
        cap: round_cap,
    });
    finish!(AgentTurnEventBody::Done)
}
