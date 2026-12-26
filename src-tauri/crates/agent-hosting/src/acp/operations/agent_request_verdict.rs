use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, Text, wire};
use turn_judge::{
    AgentRuns, Allowed, Arguments, Asking, Because, Call, Fact, HostedCall, JudgeFacts, Known,
    Mandate, OpenedFolders, PlainCommand, ReadIn, Refusal, Review, StartedBy, ToolName, TurnId,
    TurnRemovals, TurnStart, TurnTools, Undo, Verdict, Within, Work, first_path, judge, turns_on,
};

use crate::acp::session::hand_server::HandNow;
use crate::acp::session::hosted_agents::HostedAgents;
use granted_vault::{AskedVault, VaultRefused};
use granted_vault::{copies_of, opened_project};

/// A name, or a path as long as any system takes one.
const LONGEST_NAME: usize = 8_192;
/// A page a person would read is a hundredth of this; a longer write asks.
const LONGEST_ARGUMENTS: usize = 8 * 1024 * 1024;
/// More files than one edit names; a longer list asks.
const MOST_LISTED: usize = 256;

pub(crate) struct AgentRequestVerdict;

/// What a hosted agent asked, as the conversation read it. Where its files lie is read here, from the
/// session, and is no part of the question. The caller applies nothing on this answer alone: it reads
/// the setting and the undo of its turn once it has it.
#[wire(input)]
pub(crate) struct AgentRequestVerdictInput {
    session_id: Text<LONGEST_NAME>,
    /// The vault of the conversation, as it was opened.
    vault_path: AskedVault,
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
    /// The organization document Atlas's judge found fitting, below the vault.
    organization_fits: Option<Text<LONGEST_NAME>>,
    removals: TurnRemovals,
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
    /// An act in an app of the person. It goes by the setting, and no undo of Atlas reaches there.
    UsesHand,
    /// An act in an app, in a turn that only reads: the person is not asked either.
    RefusesHand,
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
                Allowed::UsesHand => Self::UsesHand,
                Allowed::Applies { target, removes } => Self::Applies { target, removes },
            },
            Verdict::AskPerson(Because::OverBudget { target, removes }) => {
                Self::AsksOverBudget { target, removes }
            }
            Verdict::Refuse(Refusal::OnlyReads) => Self::RefusesHand,
            Verdict::AskPerson(_) | Verdict::Refuse(_) => Self::Asks,
        }
    }
}

/// A turn as the page knows it: it holds the turn, and lays its setting, its mode and its undo over
/// the answer. So the mandate here is the widest one of `session`, but for a turn the hand knows to only
/// read.
fn mandate_of(
    session: &str,
    folders: OpenedFolders,
    agents: &HostedAgents,
    hand: Option<HandNow>,
) -> Mandate {
    Mandate::new(TurnStart {
        turn: TurnId {
            conversation: session.to_string(),
            turn: String::new(),
        },
        started_by: StartedBy::Person,
        folders,
        asking: Asking::ByTheRule,
        work: if hand.is_some_and(|hand| hand.only_looks) {
            Work::ReadOnly
        } else {
            Work::Changes
        },
        within: agents
            .works_on_a_fix(session)
            .then_some(Within::FixWorktree),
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
        let Ok(arguments) = serde_json::from_str::<Arguments>(asked.arguments.as_str()) else {
            return Ok(HostedVerdict::Asks);
        };
        let kind = asked.tool_kind.as_ref().map(Text::as_str);
        let path = first_path(&arguments);
        let session = asked.session_id.as_str();
        let placed = match PlainCommand::of(kind, &arguments) {
            Some(command) => self.places_command(session, command),
            None => self.places(session, path),
        };
        let listed: Vec<&str> = asked.listed.as_slice().iter().map(Text::as_str).collect();
        let hand = self.hand_now(session);
        let call = Call::Hosted(HostedCall {
            tool: asked.tool.as_ref().map(Text::as_str),
            name_is: asked.name_is,
            kind,
            review: asked.review,
            path,
            listed: &listed,
            arguments: &arguments,
            atlas_server: asked.atlas_server.as_ref().map(Text::as_str),
            hand_server: hand.map(|hand| hand.server),
        });
        let named = asked.vault_path.as_named();
        let mut mandate = mandate_of(session, OpenedFolders::new(named, None), self, hand);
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
                session,
                OpenedFolders::new(named, project.as_deref()),
                self,
                hand,
            );
            facts.agent_runs = Known::Yes(if self.runs_in(session, &vault) {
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
