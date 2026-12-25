//! One agent program's end of the pipe, as a state machine: lines and answers go in, and what comes
//! out waits in [`ProtocolClient::next_step`], in the order it must happen. It reads no pipe, starts
//! no thread and asks no clock, so whoever holds the program says what time it is.
//!
//! It names no program and decides no request. What one program does its own way is in
//! its [`Adapter`].

mod calls;
mod modes;

use std::collections::VecDeque;
use std::time::Instant;

use agent_programs::Adapter;
use serde_json::{Map, Value, json};

use self::calls::{Asked, Calls};
use self::modes::ModesTold;
use super::question::{Question, ToldCalls};
use agent_protocol::{
    AgentAsk, AgentLine, AgentNews, AgentSaid, Answer, AtlasAnswer, AtlasCall, AtlasSaid, CallId,
    ClientCapabilities, ClientInfo, ConfigOptions, Initialize, Initialized, LongAsk, McpServer,
    ModeId, ModelId, NotOffered, Opened, OptionId, PermissionOutcome, Prompt, PromptBlock,
    RequestId, RpcError, SessionCancel, SessionId, SessionList, SessionLoad, SessionNew,
    SessionRow, SessionRows, SessionUpdate, SetConfigOption, SetMode, SetModel, SystemPrompt,
    TurnEnded, Unknown, Unread,
};

const PROTOCOL_VERSION: u16 = 1;

#[cfg(test)]
#[path = "client_tests.rs"]
mod client_tests;
#[cfg(test)]
#[path = "replay_tests.rs"]
mod replay_tests;

/// What the holder of the program does next.
#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    /// Goes to the program's input, whole and before any later one.
    Write(AtlasSaid),
    Hear(Heard),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Heard {
    Update {
        session_id: Option<SessionId>,
        update: SessionUpdate,
    },
    /// Waits for [`ProtocolClient::answer`].
    Asked(Question),
    /// The program took a question back, or its turn was stopped. No answer is due.
    Settled(RequestId),
    /// A question that says nothing of what it would do was refused, and no person saw it.
    RefusedUnstated,
    Answered {
        call: CallId,
        answer: Result<Reply, CallFailure>,
    },
    /// A message only an adapter of its program can read.
    Told(Unknown),
    /// The program could not read a line of Atlas and does not say which: a cancel may be lost.
    LineLost(RpcError),
    /// For the log.
    Notice(Notice),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Notice {
    /// A banner, or a line cut in the middle.
    NotJson,
    /// The program asked for something Atlas does not do, and was told so.
    Declined {
        method: String,
    },
    TooLong {
        bytes: usize,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Reply {
    Ready(Initialized),
    Opened(Box<OpenedSession>),
    Listed(Vec<SessionRow>),
    Ended(TurnEnded),
    ModelSet,
    ModeSet(ModeMove),
    /// Every setting again.
    OptionSet(ConfigOptions),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenedSession {
    pub session_id: SessionId,
    pub opened: Opened,
    /// The mode it is in; of several the program stated, one that may not ask comes first.
    pub mode: Option<ModeId>,
}

/// What an answer to a change of mode says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModeMove {
    /// The program is known to be in the wanted mode.
    Known,
    /// The program answered and is not known to be there: it counts as one that may not ask.
    NotKnown,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CallFailure {
    Refused(RpcError),
    TimedOut,
    /// It never reached the program.
    NotWritten,
    /// The conversation was opened without a name.
    Unnamed,
    /// The program ended first.
    Closed,
}

/// How a conversation is started or reopened.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Opening {
    pub cwd: String,
    pub mcp_servers: Vec<McpServer>,
    /// Added to the program's own instructions, which are what make it that tool.
    pub instructions: Option<String>,
    /// What only one program reads; it stands beside the instructions where those travel there.
    pub meta: Option<Map<String, Value>>,
}

#[derive(Debug)]
pub struct ProtocolClient {
    adapter: Adapter,
    calls: Calls,
    questions: Vec<OpenQuestion>,
    told: ToldCalls,
    modes: ModesTold,
    instructions_go: InstructionsGo,
    steps: VecDeque<Step>,
}

#[derive(Debug)]
struct OpenQuestion {
    id: RequestId,
    options: Vec<OptionId>,
    refusal: Option<OptionId>,
}

/// Where the program reads added instructions.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum InstructionsGo {
    InSystemPrompt,
    InMeta,
}

impl ProtocolClient {
    pub fn new(adapter: Adapter) -> Self {
        Self {
            adapter,
            calls: Calls::default(),
            questions: Vec::new(),
            told: ToldCalls::default(),
            modes: ModesTold::new(adapter.modes),
            instructions_go: InstructionsGo::InMeta,
            steps: VecDeque::new(),
        }
    }

    /// For a program that starts after the one spoken to so far.
    pub fn starts_again(&mut self) {
        *self = Self {
            calls: Calls::after(&self.calls),
            ..Self::new(self.adapter)
        };
    }

    pub fn next_step(&mut self) -> Option<Step> {
        self.steps.pop_front()
    }

    pub fn initialize(&mut self, client_info: ClientInfo, now: Instant) -> CallId {
        let call = AtlasCall::Initialize(Initialize {
            protocol_version: PROTOCOL_VERSION,
            client_capabilities: ClientCapabilities {},
            client_info,
        });
        self.call(call, Asked::Initialize, now)
    }

    pub fn open(&mut self, opening: Opening, now: Instant) -> CallId {
        self.told.forget();
        let (system_prompt, meta) = self.instructed(opening.instructions, opening.meta);
        let call = AtlasCall::New(SessionNew {
            cwd: opening.cwd,
            mcp_servers: opening.mcp_servers,
            system_prompt,
            meta,
        });
        let since = self.modes.words();
        self.call(call, Asked::New { since }, now)
    }

    pub fn reopen(&mut self, session_id: SessionId, opening: Opening, now: Instant) -> CallId {
        self.told.forget();
        let (system_prompt, meta) = self.instructed(opening.instructions, opening.meta);
        let since = self.modes.words();
        let asked = Asked::Load {
            session_id: session_id.clone(),
            since,
        };
        let call = AtlasCall::Load(SessionLoad {
            session_id,
            cwd: opening.cwd,
            mcp_servers: opening.mcp_servers,
            system_prompt,
            meta,
        });
        self.call(call, asked, now)
    }

    /// The conversations of one folder.
    pub fn list(&mut self, cwd: String, now: Instant) -> CallId {
        let asked = Asked::List { cwd: cwd.clone() };
        self.call(AtlasCall::List(SessionList { cwd }), asked, now)
    }

    pub fn prompt(
        &mut self,
        session_id: SessionId,
        prompt: Vec<PromptBlock>,
        now: Instant,
    ) -> CallId {
        let call = AtlasCall::Prompt(Prompt { session_id, prompt });
        self.call(
            call,
            Asked::Prompt {
                is_cancelled: false,
            },
            now,
        )
    }

    pub fn set_model(&mut self, session_id: SessionId, model_id: ModelId, now: Instant) -> CallId {
        let call = AtlasCall::SetModel(SetModel {
            session_id,
            model_id,
        });
        self.call(call, Asked::SetModel, now)
    }

    pub fn set_mode(&mut self, session_id: SessionId, mode_id: ModeId, now: Instant) -> CallId {
        let asked = Asked::SetMode(self.modes.before(&session_id, &mode_id));
        let call = AtlasCall::SetMode(SetMode {
            session_id,
            mode_id,
        });
        self.call(call, asked, now)
    }

    /// Chooses a value of a setting the program offers of its own.
    pub fn set_option(&mut self, chosen: SetConfigOption, now: Instant) -> CallId {
        let asked = Asked::SetOption {
            session_id: chosen.session_id.clone(),
        };
        self.call(AtlasCall::SetConfigOption(chosen), asked, now)
    }

    /// The mode the conversation is known to be in.
    pub fn mode_of(&self, session_id: &SessionId) -> Option<&ModeId> {
        self.modes.of(session_id)
    }

    /// Stops the turn. Every open question is answered `cancelled`, and so is one the program still
    /// asks before the turn's own answer.
    pub fn cancel(&mut self, session_id: SessionId) {
        self.told.forget_in(&session_id);
        self.calls.cancel_prompts();
        self.write(AtlasSaid::Cancels(SessionCancel { session_id }));
        for question in std::mem::take(&mut self.questions) {
            self.settle(question.id.clone(), PermissionOutcome::Cancelled);
            self.hear_of(Heard::Settled(question.id));
        }
    }

    /// Answers a question with one of its options. Without one, or with one it does not offer, it is
    /// refused once, or `cancelled` where it offers no way to refuse. A question that is settled by
    /// now gets no second answer.
    pub fn answer(&mut self, id: &RequestId, chosen: Option<OptionId>) {
        let Some(at) = self.questions.iter().position(|open| open.id == *id) else {
            return;
        };
        let OpenQuestion {
            id,
            options,
            refusal,
        } = self.questions.remove(at);
        let offered = chosen.filter(|chosen| options.contains(chosen));
        let outcome = offered
            .or(refusal)
            .map_or(PermissionOutcome::Cancelled, |option_id| {
                PermissionOutcome::Selected { option_id }
            });
        self.settle(id, outcome);
    }

    /// Every open call gets its whole time again: a first start downloads the program, and nothing
    /// answers meanwhile.
    pub fn extend_deadlines(&mut self, now: Instant) {
        self.calls.extend(now);
    }

    /// When [`Self::pass_deadlines`] has something to do next.
    pub fn next_deadline(&self) -> Option<Instant> {
        self.calls.next_deadline()
    }

    pub fn pass_deadlines(&mut self, now: Instant) {
        for call in self.calls.take_late(now) {
            self.answered(call, Err(CallFailure::TimedOut));
        }
    }

    /// The call's line did not reach the program.
    pub fn not_written(&mut self, call: CallId) {
        if self.calls.take(call).is_some() {
            self.answered(call, Err(CallFailure::NotWritten));
        }
    }

    /// The program is gone: what is left to do, and an end for every open call and question.
    pub fn close(mut self) -> impl Iterator<Item = Step> {
        for question in std::mem::take(&mut self.questions) {
            self.hear_of(Heard::Settled(question.id));
        }
        for call in self.calls.take_all() {
            self.answered(call, Err(CallFailure::Closed));
        }
        self.steps.into_iter()
    }

    pub fn hear(&mut self, line: AgentLine) {
        match line.into_said() {
            Ok(AgentSaid::Asks { id, ask }) => self.asked(id, ask),
            Ok(AgentSaid::Tells(news)) => self.told_of(news),
            Ok(AgentSaid::Answers { id, answer }) => self.answer_came(&id, &answer),
            Ok(AgentSaid::CouldNotRead(error)) => self.hear_of(Heard::LineLost(error)),
            Err(Unread::Blank | Unread::NotAMessage) => {}
            Err(Unread::NotJson) => self.hear_of(Heard::Notice(Notice::NotJson)),
            Err(Unread::TooLong { bytes, ask }) => {
                self.hear_of(Heard::Notice(Notice::TooLong { bytes }));
                if let Some(LongAsk { id, method }) = ask {
                    self.refuse_long(id, &method);
                }
            }
        }
    }

    fn asked(&mut self, id: RequestId, ask: AgentAsk) {
        let request = match ask {
            AgentAsk::Permission(request) => request,
            AgentAsk::Unknown(Unknown { method, .. }) => return self.decline(id, method),
        };
        let question = self.told.question(id.clone(), request, &self.adapter);
        if self.calls.has_cancelled_prompt() {
            return self.settle(id, PermissionOutcome::Cancelled);
        }
        let Some(question) = question else {
            // No `reject_once`, which would be an answer nobody gave.
            self.settle(id, PermissionOutcome::Cancelled);
            return self.hear_of(Heard::RefusedUnstated);
        };
        let options = question.request.options.iter().flatten();
        self.questions.push(OpenQuestion {
            id,
            options: options.map(|option| option.option_id.clone()).collect(),
            refusal: question.request.refusal().cloned(),
        });
        self.hear_of(Heard::Asked(question));
    }

    /// Silence would leave the program waiting.
    fn decline(&mut self, id: RequestId, method: String) {
        let answer = AtlasAnswer::NotOffered(NotOffered::method(&method));
        self.hear_of(Heard::Notice(Notice::Declined { method }));
        self.write(AtlasSaid::Answers { id, answer });
    }

    fn refuse_long(&mut self, id: RequestId, method: &str) {
        if LongAsk::is_permission(method) {
            self.settle(id, PermissionOutcome::Cancelled);
            self.hear_of(Heard::RefusedUnstated);
        } else {
            self.decline(id, method.to_string());
        }
    }

    fn told_of(&mut self, news: AgentNews) {
        match news {
            AgentNews::Update { session_id, update } => {
                if let Some(session) = &session_id {
                    self.told.hear(session, &update, &self.adapter.requests);
                    self.modes.hear(session, &update);
                }
                self.hear_of(Heard::Update { session_id, update });
            }
            AgentNews::Withdraws(withdrawal) => {
                let id = withdrawal.request_id;
                if let Some(at) = self.questions.iter().position(|open| open.id == id) {
                    self.questions.remove(at);
                    self.hear_of(Heard::Settled(id));
                }
            }
            AgentNews::Unknown(unknown) => self.hear_of(Heard::Told(unknown)),
        }
    }

    fn answer_came(&mut self, id: &RequestId, answer: &Answer) {
        let Some(call) = id.call() else { return };
        let Some(asked) = self.calls.take(call) else {
            return;
        };
        let reply = self.reply(asked, answer);
        self.answered(call, reply);
    }

    fn reply(&mut self, asked: Asked, answer: &Answer) -> Result<Reply, CallFailure> {
        let refused = |error: &RpcError| CallFailure::Refused(error.clone());
        Ok(match asked {
            Asked::Initialize => {
                let ready: Initialized = answer.result().map_err(refused)?;
                if ready.takes_system_prompt() {
                    self.instructions_go = InstructionsGo::InSystemPrompt;
                }
                Reply::Ready(ready)
            }
            Asked::New { since } => {
                let opened: Opened = answer.result().map_err(refused)?;
                let named = opened.session_id.clone();
                let session = named.filter(|id| !id.as_str().is_empty());
                self.opened(session.ok_or(CallFailure::Unnamed)?, opened, since)
            }
            Asked::Load { session_id, since } => {
                let opened: Opened = answer.result().map_err(refused)?;
                // The calls it told again ran long ago: no later request is about one of them.
                self.told.forget();
                let session = opened.session_id.clone().unwrap_or(session_id);
                self.opened(session, opened, since)
            }
            Asked::List { cwd } => match answer.result::<SessionRows>() {
                Ok(listed) => Reply::Listed(rows_in(&cwd, listed)),
                // A program that lists nothing has no earlier conversation to show.
                Err(error) if error.code() == Some(RpcError::METHOD_NOT_FOUND) => {
                    Reply::Listed(Vec::new())
                }
                Err(error) => return Err(refused(error)),
            },
            Asked::Prompt { .. } => Reply::Ended(answer.result().map_err(refused)?),
            Asked::SetModel => match answer {
                Answer::Result(_) => Reply::ModelSet,
                Answer::Error(error) => return Err(refused(error)),
            },
            Asked::SetOption { session_id } => {
                let options: ConfigOptions = answer.result().map_err(refused)?;
                self.modes.hear_options(&session_id, &options);
                Reply::OptionSet(options)
            }
            Asked::SetMode(wanted) => match answer {
                Answer::Result(_) => Reply::ModeSet(self.modes.moved(wanted)),
                // Refusing to change to the mode it is already in is no failure.
                Answer::Error(_) if self.modes.is_in(&wanted) => Reply::ModeSet(ModeMove::Known),
                Answer::Error(error) => return Err(refused(error)),
            },
        })
    }

    fn opened(&mut self, session_id: SessionId, opened: Opened, since: u64) -> Reply {
        let mode = self.modes.opened(&session_id, &opened, since);
        Reply::Opened(Box::new(OpenedSession {
            session_id,
            opened,
            mode,
        }))
    }

    fn instructed(
        &self,
        instructions: Option<String>,
        meta: Option<Map<String, Value>>,
    ) -> (Option<SystemPrompt>, Option<Map<String, Value>>) {
        let Some(text) = instructions.filter(|text| !text.is_empty()) else {
            return (None, meta);
        };
        match self.instructions_go {
            InstructionsGo::InSystemPrompt => {
                let content = vec![PromptBlock::Text { text }];
                (Some(SystemPrompt::Append { content }), meta)
            }
            InstructionsGo::InMeta => {
                let mut members = Map::new();
                members.insert("systemPrompt".to_string(), json!({ "append": text }));
                members.extend(meta.into_iter().flatten());
                (None, Some(members))
            }
        }
    }

    fn call(&mut self, call: AtlasCall, asked: Asked, now: Instant) -> CallId {
        let id = self.calls.open(asked, now);
        self.write(AtlasSaid::Calls { id, call });
        id
    }

    fn settle(&mut self, id: RequestId, outcome: PermissionOutcome) {
        let answer = AtlasAnswer::Permission(outcome);
        self.write(AtlasSaid::Answers { id, answer });
    }

    fn answered(&mut self, call: CallId, answer: Result<Reply, CallFailure>) {
        self.hear_of(Heard::Answered { call, answer });
    }

    fn write(&mut self, said: AtlasSaid) {
        self.steps.push_back(Step::Write(said));
    }

    fn hear_of(&mut self, heard: Heard) {
        self.steps.push_back(Step::Hear(heard));
    }
}

/// Programs ignore the folder the list was asked for, and another folder's titles must not show.
fn rows_in(cwd: &str, listed: SessionRows) -> Vec<SessionRow> {
    let folder = |path: &str| path.trim().trim_end_matches('/').to_string();
    let asked = folder(cwd);
    let mut rows = listed.sessions.unwrap_or_default();
    rows.retain(|row| {
        !asked.is_empty() && !row.session_id.as_str().is_empty() && folder(&row.cwd) == asked
    });
    rows
}
