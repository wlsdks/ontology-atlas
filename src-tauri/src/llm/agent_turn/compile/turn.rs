//! One Compile turn's rounds. It differs from the panel's (`rounds.rs`) in three ways: the tools
//! run here and ask nobody, the model is nudged on when it stops early, and a wrap-up that fails
//! still ends the turn with what was proposed, because that is already ready to be shown.

use super::super::citation::extract_citations;
use super::super::js_text::trim;
use super::super::next_step::split_next_step;
use super::super::notice::{answered_error, send_failure_error};
use super::super::protocol::{
    AgentTurnEvent, AgentTurnEventBody, NoticeCode, ToolArgs, TurnErrorCode,
};
use super::super::provider::{
    Adapter, AgentTool, NormalizedResponse, NormalizedStop, Retry, Review, ToolResultPayload,
    TurnAssembly, WireExchange,
};
use super::super::rounds::{
    AGENT_TOOL_CALLS_PER_ROUND, AGENT_TURN_VAULT_CHAR_CAP, Outbound, OutboundSend, SendFailure,
    Sink,
};
use super::super::scope::{ScopeCount, counted_chars};
use super::super::tool_branches::failed_execution;
use super::protocol::CompileTurnEnd;
use super::review::review;
use super::tools::{Surroundings, Tools};
use super::{COMPILE_ROUND_CAP, build_body};

/// What the turn says to the model on every send, besides the rounds so far.
#[derive(Debug, Clone, Copy)]
pub(super) struct Spoken<'a> {
    pub model: &'a str,
    pub system: &'a str,
    pub screen_context_block: &'a str,
    pub brief: &'a str,
}

/// How a turn ended before its proposals are counted.
enum Ending {
    Done,
    Cancelled,
    Failed {
        code: TurnErrorCode,
        detail: Option<String>,
    },
}

impl Ending {
    fn failed(code: TurnErrorCode, detail: Option<String>) -> Ending {
        Ending::Failed { code, detail }
    }
}

fn to_u32(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

struct Turn<'a, O, K> {
    spoken: Spoken<'a>,
    outbound: &'a mut O,
    sink: &'a mut K,
    /// Stop, a reload or a closed window; asked between steps.
    stopped: &'a dyn Fn() -> bool,
    seq: u32,
    rounds: u32,
    sent_chars: usize,
    audit_count: u32,
    scope: ScopeCount,
    exchanges: Vec<WireExchange>,
}

impl<O: Outbound, K: Sink> Turn<'_, O, K> {
    fn emit(&mut self, body: AgentTurnEventBody) {
        self.seq += 1;
        self.sink.emit(AgentTurnEvent {
            seq: self.seq,
            body,
        });
    }

    fn notice(&mut self, code: NoticeCode) {
        self.emit(AgentTurnEventBody::Notice {
            code,
            round: self.rounds,
            cap: COMPILE_ROUND_CAP,
        });
    }

    fn assembly<'t>(&'t self, tools: &'t [AgentTool]) -> TurnAssembly<'t> {
        TurnAssembly {
            model: self.spoken.model,
            system: self.spoken.system,
            user_text: self.spoken.brief,
            screen_context_block: self.spoken.screen_context_block,
            exchanges: &self.exchanges,
            tools,
        }
    }

    /// Composes one body, counts its scope from that body and sends it. What was sent is counted
    /// only once an answer arrived; its audit line was written before it left.
    fn send(
        &mut self,
        tools: &[AgentTool],
        is_round: bool,
    ) -> Result<(u16, String, bool), SendFailure> {
        let body = build_body(&self.assembly(tools));
        let scope = self.scope.for_body(&body);
        let echo = self.outbound.send(&OutboundSend {
            body: &body,
            scope: &scope,
            model: self.spoken.model,
            question: self.spoken.brief,
        })?;
        self.rounds += u32::from(is_round);
        self.sent_chars += counted_chars(&body);
        self.audit_count += 1;
        self.emit(AgentTurnEventBody::Sent {
            rounds_used: self.rounds,
            sent_chars: to_u32(self.sent_chars),
            audit_count: self.audit_count,
        });
        Ok((echo.status, echo.body, echo.mentions_key))
    }

    /// Sends one round and reads its answer; `Err` is how the turn ends.
    fn round(&mut self, tools: &[AgentTool]) -> Result<NormalizedResponse, Ending> {
        let answer = self.send(tools, true);
        if (self.stopped)() {
            return Err(Ending::Cancelled);
        }
        let (status, body, mentions_key) = match answer {
            Ok(answer) => answer,
            Err(failure) => {
                return Err(match send_failure_error(&failure) {
                    Some((code, detail)) => Ending::failed(code, detail),
                    None => Ending::Cancelled,
                });
            }
        };
        if !(200..300).contains(&status) {
            let (code, detail) = answered_error(status, &body, mentions_key);
            return Err(Ending::failed(code, detail));
        }
        let parsed = Adapter::Openai.parse_response(&body);
        let code = match parsed.stop {
            NormalizedStop::Refusal => TurnErrorCode::ProviderRefused,
            NormalizedStop::Error => TurnErrorCode::Failed,
            _ => return Ok(parsed),
        };
        let detail = parsed.error_message.filter(|message| !message.is_empty());
        Err(Ending::failed(code, detail))
    }

    fn say(&mut self, text: &str) {
        // The next-step line comes off first, or it would be read as a paragraph.
        let split = split_next_step(text);
        let cited = extract_citations(&split.body, self.scope.read_slugs());
        self.emit(AgentTurnEventBody::Text {
            paragraphs: cited.paragraphs,
            grounding: cited.grounding,
            sources: self.scope.read_slugs().to_vec(),
            next_step: split.next_step,
        });
    }

    /// Runs the round's calls one after another, so the screen shows which file is open now. A
    /// call past the round's limit is answered without running.
    fn run_calls<W: Surroundings>(&mut self, parsed: NormalizedResponse, tools: &mut Tools<'_, W>) {
        let mut results = Vec::with_capacity(parsed.tool_calls.len());
        for (index, call) in parsed.tool_calls.into_iter().enumerate() {
            if (self.stopped)() {
                break;
            }
            let execution = if index >= AGENT_TOOL_CALLS_PER_ROUND {
                failed_execution(&call.name, "too_many_tool_calls_this_round")
            } else {
                self.emit(AgentTurnEventBody::ToolCall {
                    call_id: call.id.clone(),
                    name: call.name.clone(),
                    args: ToolArgs(call.args.clone()),
                    gate: None,
                    previews: false,
                });
                tools.execute(&call)
            };
            self.emit(AgentTurnEventBody::ToolResult {
                call_id: call.id.clone(),
                name: call.name.clone(),
                args: ToolArgs(call.args),
                target: execution.target.clone(),
                sent_chars: to_u32(counted_chars(&execution.content)),
                outcome: execution.outcome,
                summary: execution.summary,
                applied: execution.applied,
            });
            self.scope.note_call(
                &call.name,
                &execution.target,
                &execution.read_slugs,
                execution.vault_chars,
            );
            results.push(ToolResultPayload {
                id: call.id,
                name: call.name,
                content: execution.content,
                is_error: execution.is_error,
            });
        }
        self.exchanges.push(WireExchange {
            assistant: parsed.raw,
            tool_results: results,
            retry: None,
        });
    }

    fn run<W: Surroundings>(&mut self, list: &[AgentTool], tools: &mut Tools<'_, W>) -> Ending {
        while self.rounds < COMPILE_ROUND_CAP {
            if (self.stopped)() {
                return Ending::Cancelled;
            }
            let parsed = match self.round(list) {
                Ok(parsed) => parsed,
                Err(ending) => return ending,
            };
            match review(&self.assembly(list), &parsed) {
                Review::Accept => {}
                Review::Retry {
                    expected_tool,
                    message,
                } => {
                    self.exchanges.push(WireExchange {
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
                    return Ending::failed(TurnErrorCode::Failed, Some(message));
                }
            }
            // A call cut at the output limit may hold half its arguments, so it never runs.
            if parsed.stop == NormalizedStop::Length {
                if !trim(&parsed.text).is_empty() {
                    self.say(&parsed.text);
                }
                return Ending::Done;
            }
            if parsed.tool_calls.is_empty() {
                self.say(&parsed.text);
                if !self.scope.has_calls() {
                    self.notice(NoticeCode::NoToolCall);
                }
                return Ending::Done;
            }
            if !trim(&parsed.text).is_empty() {
                self.say(&parsed.text);
            }
            self.run_calls(parsed, tools);
            if (self.stopped)() {
                return Ending::Cancelled;
            }
            // Unlike the panel, no closing request: this card never shows a closing answer.
            if self.scope.vault_chars() > AGENT_TURN_VAULT_CHAR_CAP {
                self.notice(NoticeCode::RoundCap);
                return Ending::Done;
            }
        }
        self.wrap_up()
    }

    /// The round cap is reached: asks once more, with no tools. Whatever comes back, the pages
    /// proposed before it stand.
    fn wrap_up(&mut self) -> Ending {
        if !(self.stopped)()
            && let Ok((_, body, _)) = self.send(&[], false)
            && !(self.stopped)()
        {
            let parsed = Adapter::Openai.parse_response(&body);
            if !trim(&parsed.text).is_empty() {
                self.say(&parsed.text);
            }
        }
        if (self.stopped)() {
            return Ending::Cancelled;
        }
        self.notice(NoticeCode::RoundCap);
        Ending::Done
    }
}

/// Runs one turn to its end. The proposals come back only from a turn that finished.
pub(super) fn run_turn<O: Outbound, W: Surroundings, K: Sink>(
    spoken: Spoken<'_>,
    list: &[AgentTool],
    mut tools: Tools<'_, W>,
    outbound: &mut O,
    sink: &mut K,
    stopped: &dyn Fn() -> bool,
) -> CompileTurnEnd {
    let mut turn = Turn {
        spoken,
        outbound,
        sink,
        stopped,
        seq: 0,
        rounds: 0,
        sent_chars: 0,
        audit_count: 0,
        scope: ScopeCount::default(),
        exchanges: Vec::new(),
    };
    match turn.run(list, &mut tools) {
        Ending::Done => CompileTurnEnd::Done {
            proposals: tools.into_proposals(),
        },
        Ending::Cancelled => CompileTurnEnd::Cancelled,
        Ending::Failed { code, detail } => CompileTurnEnd::Failed { code, detail },
    }
}
