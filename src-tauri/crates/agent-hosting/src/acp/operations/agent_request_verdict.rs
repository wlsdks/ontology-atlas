use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};
use turn_judge::{
    AgentRuns, Allowed, Arguments, Asking, Because, Call, Fact, HostedCall, JudgeFacts, Known,
    Mandate, OpenedFolders, Placed, PlainCommand, ReadIn, Review, StartedBy, ToolName, TurnId,
    TurnRemovals, TurnStart, TurnTools, Undo, Verdict, Within, Work, first_path, judge, turns_on,
};

use crate::acp::session::hosted_agents::{AskedInTalk, HostedAgents, PlaceOfTalk};
use granted_vault::{AskedVault, VaultRefused};
use granted_vault::{copies_of, opened_project};

/// A name, or a path as long as any system takes one.
const LONGEST_NAME: usize = 8_192;
const LONGEST_ID: usize = 64;
/// A page a person would read is a hundredth of this; a longer write asks.
const LONGEST_ARGUMENTS: usize = 8 * 1024 * 1024;
/// More files than one edit names; a longer list asks.
const MOST_LISTED: usize = 256;

pub(crate) struct AgentRequestVerdict;

/// Where the files of a request lie is read here, from where its agent was started, and is no part of the
/// question. The caller applies nothing on this answer alone: it reads the setting and the undo of its
/// turn once it has it.
#[wire(input)]
pub(crate) struct AgentRequestVerdictInput {
    /// The vault of the conversation, as it was opened.
    vault_path: AskedVault,
    request: JudgedRequest,
    /// The organization document Atlas's judge found fitting, below the vault.
    organization_fits: Option<Text<LONGEST_NAME>>,
    removals: TurnRemovals,
}

#[wire(input)]
pub(crate) enum JudgedRequest {
    /// One that waits in the conversation of a terminal. All of it is held here.
    InTalk {
        terminal: Text<LONGEST_ID>,
        ask: Text<LONGEST_ID>,
    },
    InSession {
        request: RequestInSession,
    },
}

/// What an agent of a session asked, as the page read it.
#[wire(input)]
pub(crate) struct RequestInSession {
    session_id: Text<LONGEST_NAME>,
    tool: Option<Text<LONGEST_NAME>>,
    name_is: ToolName,
    tool_kind: Option<Text<LONGEST_NAME>>,
    review: Review,
    /// The files the request lists beside its arguments.
    listed: List<Text<LONGEST_NAME>, MOST_LISTED>,
    /// The tool's arguments, a JSON object as text.
    arguments: Text<LONGEST_ARGUMENTS>,
    /// The name the session gave the Atlas server; null when it has none.
    atlas_server: Option<Text<LONGEST_NAME>>,
}

/// One request, whichever way it came.
struct Asked<'a> {
    conversation: &'a str,
    tool: Option<&'a str>,
    name_is: ToolName,
    kind: Option<&'a str>,
    review: Review,
    listed: Vec<&'a str>,
    arguments: Arguments,
    atlas_server: Option<&'a str>,
    of: AgentOf<'a>,
}

#[derive(Clone, Copy)]
enum AgentOf<'a> {
    Session(&'a str),
    Talk(&'a PlaceOfTalk),
}

impl<'a> Asked<'a> {
    fn in_session(asked: &'a RequestInSession) -> Option<Self> {
        let session = asked.session_id.as_str();
        Some(Self {
            conversation: session,
            tool: asked.tool.as_ref().map(Text::as_str),
            name_is: asked.name_is,
            kind: asked.tool_kind.as_ref().map(Text::as_str),
            review: asked.review,
            listed: asked.listed.as_slice().iter().map(Text::as_str).collect(),
            arguments: serde_json::from_str(asked.arguments.as_str()).ok()?,
            atlas_server: asked.atlas_server.as_ref().map(Text::as_str),
            of: AgentOf::Session(session),
        })
    }

    /// `None` where the arguments are not held whole.
    fn in_talk(terminal: &'a str, asked: &'a mut AskedInTalk) -> Option<Self> {
        let arguments = asked.arguments.take()?.into_iter().collect();
        let (tool, atlas_server) = (asked.tool.as_str(), asked.atlas_server.as_deref());
        Some(Self {
            conversation: terminal,
            tool: Some(tool),
            // The agent's program names it apart from what the tool was given.
            name_is: ToolName::Verified,
            kind: kind_of(tool),
            review: Review::of(Some(tool), atlas_server),
            listed: Vec::new(),
            arguments,
            atlas_server,
            of: AgentOf::Talk(&asked.place),
        })
    }

    fn works_on_a_fix(&self, agents: &HostedAgents) -> bool {
        match self.of {
            AgentOf::Session(session) => agents.works_on_a_fix(session),
            AgentOf::Talk(place) => place.fix.is_some(),
        }
    }

    fn runs_in(&self, agents: &HostedAgents, vault: &Path) -> bool {
        match self.of {
            AgentOf::Session(session) => agents.runs_in(session, vault),
            AgentOf::Talk(place) => place.folder() == vault,
        }
    }

    fn placed(&self, agents: &HostedAgents, path: Option<&str>) -> Placed {
        let command = PlainCommand::of(self.kind, &self.arguments);
        match (self.of, command) {
            (AgentOf::Session(session), Some(command)) => agents.places_command(session, command),
            (AgentOf::Session(session), None) => agents.places(session, path),
            // Those that only look were let go before anyone was asked.
            (AgentOf::Talk(_), Some(_)) => Placed::Elsewhere,
            (AgentOf::Talk(place), None) => agents.places_of(place, path),
        }
    }
}

/// The word the rules have for what a tool of Claude Code's own does.
fn kind_of(tool: &str) -> Option<&'static str> {
    match tool {
        "Edit" | "MultiEdit" | "Write" | "NotebookEdit" => Some("edit"),
        "Bash" | "PowerShell" => Some("execute"),
        "Read" => Some("read"),
        "Grep" | "Glob" | "LS" => Some("search"),
        "WebFetch" => Some("fetch"),
        _ => None,
    }
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum HostedVerdict {
    Asks,
    /// It changes nothing, so it goes whatever the setting.
    Reads {
        place: ReadIn,
    },
    /// An edit in the fix's own worktree. It goes by the setting and needs no undo of the turn:
    /// deleting the worktree takes it back.
    EditsFix {
        target: String,
    },
    /// It would apply, and the turn has removed as many as go without a card.
    AsksOverBudget {
        target: String,
        removes: String,
    },
    Applies {
        /// What the conversation says was applied.
        target: String,
        /// The concept a confirmed removal deletes, which counts against the turn.
        removes: Option<String>,
    },
}

impl From<Verdict> for HostedVerdict {
    fn from(verdict: Verdict) -> Self {
        match verdict {
            Verdict::Allow(proof) => match proof.into_allowed() {
                Allowed::Reads { place } => Self::Reads { place },
                Allowed::EditsFix { target } => Self::EditsFix { target },
                Allowed::Applies { target, removes } => Self::Applies { target, removes },
            },
            Verdict::AskPerson(Because::OverBudget { target, removes }) => {
                Self::AsksOverBudget { target, removes }
            }
            Verdict::AskPerson(_) | Verdict::Refuse(_) => Self::Asks,
        }
    }
}

/// A turn as the page knows it: it holds the turn, and lays its setting, its mode and its undo over
/// the answer. So the mandate here is the widest one of the conversation.
fn mandate_of(asked: &Asked<'_>, folders: OpenedFolders, agents: &HostedAgents) -> Mandate {
    Mandate::new(TurnStart {
        turn: TurnId {
            conversation: asked.conversation.to_string(),
            turn: String::new(),
        },
        started_by: StartedBy::Person,
        folders,
        asking: Asking::ByTheRule,
        work: Work::Changes,
        within: asked.works_on_a_fix(agents).then_some(Within::FixWorktree),
        tools: TurnTools::default(),
    })
}

impl Operation for AgentRequestVerdict {
    const NAME: &'static str = "agent_request_verdict";
    const SUMMARY: &'static str =
        "Whether what a hosted agent asks before a tool call goes without a card.";
}

impl Fetch for AgentRequestVerdict {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = AgentRequestVerdictInput;
    type Output = HostedVerdict;
    type Failure = VaultRefused;

    fn subject(asked: &AgentRequestVerdictInput) -> Option<Subject> {
        Some(asked.vault_path.subject())
    }
}

impl Fetches<AgentRequestVerdict> for HostedAgents {
    fn fetch(
        &self,
        asked: AgentRequestVerdictInput,
        _: &Budget,
    ) -> Result<HostedVerdict, Halt<VaultRefused>> {
        let mut in_talk;
        let request = match &asked.request {
            JudgedRequest::InSession { request } => Asked::in_session(request),
            JudgedRequest::InTalk { terminal, ask } => {
                in_talk = self.asked_in_talk(terminal.as_str(), ask.as_str());
                let in_talk = in_talk.as_mut();
                in_talk.and_then(|asked| Asked::in_talk(terminal.as_str(), asked))
            }
        };
        let Some(request) = request else {
            return Ok(HostedVerdict::Asks);
        };
        let path = first_path(&request.arguments);
        let placed = request.placed(self, path);
        let call = Call::Hosted(HostedCall {
            tool: request.tool,
            name_is: request.name_is,
            kind: request.kind,
            review: request.review,
            path,
            listed: &request.listed,
            arguments: &request.arguments,
            atlas_server: request.atlas_server,
        });
        let named = asked.vault_path.as_named();
        let mut mandate = mandate_of(&request, OpenedFolders::new(named, None), self);
        let mut facts = JudgeFacts {
            place: Known::Yes(placed),
            undo: Known::Yes(Undo::Ready),
            organization_fits: Known::Yes(asked.organization_fits.as_ref().map(Text::as_str)),
            removals: Known::Yes(asked.removals),
            ..JudgeFacts::UNREAD
        };
        // A fix works in a folder nobody opened, so the vault is looked at for a write alone.
        if turns_on(&mandate, &call, &facts) == Some(Fact::AgentRuns) {
            let vault = asked.vault_path.granted().map_err(Halt::Refused)?;
            let project = opened_project(named);
            mandate = mandate_of(
                &request,
                OpenedFolders::new(named, project.as_deref()),
                self,
            );
            facts.agent_runs = Known::Yes(if request.runs_in(self, &vault) {
                AgentRuns::InTheVault
            } else {
                AgentRuns::InAnotherFolder
            });
        }
        if let Some(Fact::Copies(files)) = turns_on(&mandate, &call, &facts) {
            facts.copies = Known::Yes(copies_of(named, &files));
        }
        Ok(judge(Some(&mandate), &call, &facts).into())
    }
}

#[cfg(test)]
#[path = "agent_request_verdict_tests.rs"]
mod tests;
