use std::time::Duration;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use agent_protocol::{
    ClientInfo, HttpServer, HttpTransport, McpServer, ModeId, ModelId, ServerValue, SessionId,
    SettingValue, StdioServer,
};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, List, Operation, Text, lists_codes, wire,
};
use serde_json::{Map, Value};
use turn_engine::{
    Beginning, EndedEarly, EndedRequest, Memory, ModesBefore, Opening, Remembered, Resume,
};
use uuid::Uuid;

use crate::acp::conversations::Conversations;
use crate::acp::conversations::held::recorded;
use crate::acp::conversations::start::{NotStarted, Place};
use agent_setup::launch::codex_config::VaultServer;
use granted_vault::AskedVault;

/// A name, or a path as long as any system takes one.
pub(crate) const LONGEST_NAME: usize = 8_192;
/// A request of a person, with what they pasted.
pub(crate) const LONGEST_WORDS: usize = 8 * 1024 * 1024;
const MOST_SERVERS: usize = 64;
const MOST_VALUES: usize = 256;
const MOST_REMEMBERED: usize = 1_000;

/// What the conversation's changes wait for each other by.
pub(crate) const CONVERSATION: &str = "conversation";

pub(crate) struct AgentStart;

#[wire(input)]
pub(crate) struct AgentStartInput {
    /// One the app holds, whose program ended; null begins one.
    conversation: Option<Text<LONGEST_NAME>>,
    /// The window that asks, which the conversation ends with.
    window: Text<LONGEST_NAME>,
    /// The program, as the registry of the protocol names it.
    runtime: Text<LONGEST_NAME>,
    /// The vault as it was opened.
    vault_path: AskedVault,
    fix: Option<FixAsked>,
    /// Whether the servers hand it Atlas's own with write consent.
    has_atlas_server: bool,
    /// The name its sessions give the Atlas server; null when it has none.
    atlas_server: Option<Text<LONGEST_NAME>>,
    servers: List<ServerAsked, MOST_SERVERS>,
    instructions: Option<Text<LONGEST_WORDS>>,
    /// What only this program reads, a JSON object as text.
    meta: Option<Text<LONGEST_WORDS>>,
    resume: ResumeAsked,
    /// Whether the program was last not held in a mode that asks.
    has_lost_its_mode: bool,
    kept_model: Option<Text<LONGEST_NAME>>,
    remembered: List<RememberedAsked, MOST_REMEMBERED>,
    app_version: Text<LONGEST_NAME>,
}

#[wire(input)]
pub(crate) struct FixAsked {
    fix: Text<LONGEST_NAME>,
    worktree: Text<LONGEST_NAME>,
}

#[wire(input)]
pub(crate) enum ServerAsked {
    Http {
        name: Text<LONGEST_NAME>,
        url: Text<LONGEST_NAME>,
        headers: List<ServerValueAsked, MOST_VALUES>,
    },
    Stdio {
        name: Text<LONGEST_NAME>,
        command: Text<LONGEST_NAME>,
        args: List<Text<LONGEST_NAME>, MOST_VALUES>,
        env: List<ServerValueAsked, MOST_VALUES>,
    },
}

#[wire(input)]
pub(crate) enum ServerValueAsked {
    Stated {
        name: Text<LONGEST_NAME>,
        value: Text<LONGEST_WORDS>,
    },
    /// The place of a secret, for which Atlas puts the value in last.
    Held {
        name: Text<LONGEST_NAME>,
        place: Text<LONGEST_NAME>,
    },
}

#[wire(input)]
pub(crate) enum ResumeAsked {
    New {},
    Session {
        session: Text<LONGEST_NAME>,
    },
    Latest {
        first: Option<Text<LONGEST_NAME>>,
        /// Conversations of work that stands apart, which are nobody's newest.
        apart: List<Text<LONGEST_NAME>, MOST_REMEMBERED>,
    },
}

#[wire(input)]
pub(crate) enum RememberedAsked {
    SeenMode {
        session: Text<LONGEST_NAME>,
        mode: Text<LONGEST_NAME>,
    },
    EndedEarly {
        session: Text<LONGEST_NAME>,
        text: Text<LONGEST_WORDS>,
        repeat: u32,
        how: EndedHow,
        has_begun: bool,
    },
}

#[wire(input)]
pub(crate) enum EndedHow {
    Stopped,
    Failed,
    OnRefusal,
}

/// Named before the press, so the page attaches to it whatever becomes of the start.
#[wire(output)]
pub(crate) struct AgentStartShown {
    conversation: String,
}

pub(crate) struct AgentStartTarget {
    place: Place,
    folder: String,
    vault_server: VaultServer,
    beginning: Beginning,
}

#[derive(PartialEq, Eq)]
pub(crate) struct AgentStartSeen {
    is_held: bool,
    /// A window closed since the offer comes back for no conversation.
    window_closings: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AgentStartFailure {
    VaultNotGranted,
    MetaUnreadable,
    /// It is of another vault, program or window.
    AnotherConversation,
    ConversationGone,
    AlreadyRuns,
    /// The one before it was to end, and nobody knows that it has.
    OneStillRuns,
    TooMany,
    /// The conversation says why.
    ProgramFailed,
    NoApp,
}

#[lists_codes]
impl FailureCode for AgentStartFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::VaultNotGranted => "agent-vault-not-granted",
            Self::MetaUnreadable => "agent-meta-unreadable",
            Self::AnotherConversation => "agent-another-conversation",
            Self::ConversationGone => "agent-conversation-gone",
            Self::AlreadyRuns => "agent-already-runs",
            Self::OneStillRuns => "agent-still-runs",
            Self::TooMany => "agent-too-many",
            Self::ProgramFailed => "agent-program-failed",
            Self::NoApp => "agent-no-app",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::VaultNotGranted => FailureClass::NotAllowed,
            Self::MetaUnreadable | Self::AnotherConversation => FailureClass::Invalid,
            Self::ConversationGone => FailureClass::Changed,
            Self::AlreadyRuns | Self::OneStillRuns | Self::TooMany => FailureClass::NotNow,
            Self::ProgramFailed | Self::NoApp => FailureClass::Outside,
        }
    }
}

impl Operation for AgentStart {
    const NAME: &'static str = "agent_start";
    const SUMMARY: &'static str =
        "Starts the program of an agent and opens a conversation with it in a vault.";
}

impl Act for AgentStart {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = AgentStartInput;
    type Shown = AgentStartShown;
    type Did = ();
    type Failure = AgentStartFailure;
}

fn owned<const MAX: usize>(text: &Text<MAX>) -> String {
    text.as_str().to_string()
}

fn values(asked: &List<ServerValueAsked, MOST_VALUES>) -> Vec<ServerValue> {
    let one = |value: &ServerValueAsked| match value {
        ServerValueAsked::Stated { name, value } => ServerValue::Stated {
            name: owned(name),
            value: SettingValue(owned(value)),
        },
        ServerValueAsked::Held { name, place } => ServerValue::Held {
            name: owned(name),
            secret_ref: owned(place),
        },
    };
    asked.as_slice().iter().map(one).collect()
}

fn server(asked: &ServerAsked) -> McpServer {
    match asked {
        ServerAsked::Http { name, url, headers } => McpServer::Http(HttpServer {
            transport: HttpTransport::Http,
            name: owned(name),
            url: owned(url),
            headers: values(headers),
        }),
        ServerAsked::Stdio {
            name,
            command,
            args,
            env,
        } => McpServer::Stdio(StdioServer {
            name: owned(name),
            command: owned(command),
            args: args.as_slice().iter().map(owned).collect(),
            env: values(env),
        }),
    }
}

fn session<const MAX: usize>(text: &Text<MAX>) -> SessionId {
    SessionId::new(text.as_str())
}

fn resume(asked: &ResumeAsked) -> Resume {
    match asked {
        ResumeAsked::New {} => Resume::New,
        ResumeAsked::Session { session: of } => Resume::Session(session(of)),
        ResumeAsked::Latest { first, apart } => Resume::Latest {
            first: first.as_ref().map(session),
            apart: apart.as_slice().iter().map(session).collect(),
        },
    }
}

fn remembered(asked: &RememberedAsked) -> Remembered {
    match asked {
        RememberedAsked::SeenMode { session: of, mode } => Remembered {
            session: session(of),
            what: Memory::SeenMode(ModeId::new(mode.as_str())),
        },
        RememberedAsked::EndedEarly {
            session: of,
            text,
            repeat,
            how,
            has_begun,
        } => Remembered {
            session: session(of),
            what: Memory::EndedEarly(EndedRequest {
                text: owned(text),
                repeat: usize::try_from(*repeat).unwrap_or(usize::MAX),
                how: match how {
                    EndedHow::Stopped => EndedEarly::Stopped,
                    EndedHow::Failed => EndedEarly::Failed,
                    EndedHow::OnRefusal => EndedEarly::OnRefusal,
                },
                has_begun: *has_begun,
            }),
        },
    }
}

impl AgentStartInput {
    fn meta(&self) -> Result<Option<Map<String, Value>>, AgentStartFailure> {
        let read = |text: &Text<LONGEST_WORDS>| serde_json::from_str(text.as_str());
        let meta = self.meta.as_ref().map(read).transpose();
        meta.map_err(|_| AgentStartFailure::MetaUnreadable)
    }

    fn beginning(
        &self,
        conversations: &Conversations,
        folder: &str,
    ) -> Result<Beginning, AgentStartFailure> {
        Ok(Beginning {
            client_info: ClientInfo {
                name: "ontology-atlas".to_string(),
                title: "Ontology Atlas".to_string(),
                version: owned(&self.app_version),
            },
            opening: Opening {
                cwd: folder.to_string(),
                mcp_servers: self.servers.as_slice().iter().map(server).collect(),
                instructions: self.instructions.as_ref().map(owned),
                meta: self.meta()?,
            },
            resume: resume(&self.resume),
            asking: conversations.asking(),
            modes_before: if self.has_lost_its_mode {
                ModesBefore::Failed
            } else {
                ModesBefore::Held
            },
            kept_model: self
                .kept_model
                .as_ref()
                .map(|model| ModelId::new(model.as_str())),
            work_mode: None,
            remembered: self.remembered.as_slice().iter().map(remembered).collect(),
            remarks: Vec::new(),
        })
    }

    fn place(&self) -> Place {
        let begun = || format!("talk-{}", Uuid::new_v4());
        Place {
            id: self.conversation.as_ref().map_or_else(begun, owned),
            window: owned(&self.window),
            runtime_id: owned(&self.runtime),
            vault: self.vault_path.as_named().to_string(),
            fix_id: self.fix.as_ref().map(|fix| owned(&fix.fix)),
            atlas_server: self.atlas_server.as_ref().map(owned),
        }
    }
}

impl Performs<AgentStart> for Conversations {
    type Target = AgentStartTarget;
    type Seen = AgentStartSeen;

    fn offer(&self, input: AgentStartInput, _: &Budget) -> OfferOf<AgentStart, Self> {
        let refused = Halt::Refused;
        if input.vault_path.granted().is_err() {
            return Err(refused(AgentStartFailure::VaultNotGranted));
        }
        let place = input.place();
        if input.conversation.is_some() {
            let held = self.get(&place.id);
            let held = held.ok_or_else(|| refused(AgentStartFailure::ConversationGone))?;
            let is_the_same = held.window == place.window
                && held.runtime_id == place.runtime_id
                && held.vault == place.vault
                && held.fix_id == place.fix_id;
            if !is_the_same {
                return Err(refused(AgentStartFailure::AnotherConversation));
            }
        }
        let worktree = input.fix.as_ref().map(|fix| owned(&fix.worktree));
        let folder = worktree.unwrap_or_else(|| place.vault.clone());
        let beginning = input.beginning(self, &folder).map_err(refused)?;
        let shown = AgentStartShown {
            conversation: place.id.clone(),
        };
        let target = AgentStartTarget {
            place,
            folder,
            vault_server: if input.has_atlas_server {
                VaultServer::Handed
            } else {
                VaultServer::NotHanded
            },
            beginning,
        };
        let seen = Performs::<AgentStart>::look(self, &target).map_err(refused)?;
        Ok(Offered {
            shown,
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &AgentStartTarget) -> Result<AgentStartSeen, AgentStartFailure> {
        Ok(AgentStartSeen {
            is_held: self.get(&target.place.id).is_some(),
            window_closings: self.closings_of(&target.place.window),
        })
    }

    fn recorded(target: &AgentStartTarget, _: &AgentStartSeen) -> Record {
        let Place {
            id,
            runtime_id,
            vault,
            ..
        } = &target.place;
        recorded(id, runtime_id, vault)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, AgentStartTarget, AgentStartSeen>,
    ) -> Became<(), AgentStartFailure> {
        let target = cleared.target();
        let started = self.start(
            &target.place,
            target.folder.clone(),
            target.vault_server,
            target.beginning.clone(),
        );
        match started {
            Ok(()) => Became::Done(()),
            Err(NotStarted::NoApp) => Became::NotDone(AgentStartFailure::NoApp),
            Err(NotStarted::AlreadyRuns) => Became::NotDone(AgentStartFailure::AlreadyRuns),
            Err(NotStarted::OneStillRuns) => Became::NotDone(AgentStartFailure::OneStillRuns),
            Err(NotStarted::NoPlace) => Became::NotDone(AgentStartFailure::TooMany),
            Err(NotStarted::ProgramFailed) => Became::NotDone(AgentStartFailure::ProgramFailed),
        }
    }

    fn claims(targets: &[(AgentStartTarget, AgentStartSeen)]) -> Vec<Claim> {
        let place = |(target, _): &(AgentStartTarget, _)| target.place.id.clone();
        targets
            .iter()
            .map(|target| Claim::named(CONVERSATION, place(target)))
            .collect()
    }
}
