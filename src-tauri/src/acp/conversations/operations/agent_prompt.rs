use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use tauri::async_runtime::block_on;
use turn_engine::{Author, NotSent, Request, TurnId, TurnTerms};
use turn_judge::{OpenedFolders, StartedBy, TurnTools, Within, Work};

use crate::acp::conversations::Conversations;
use crate::acp::conversations::held::ProgramSeen;
use crate::acp::conversations::operations::agent_start::{LONGEST_NAME, LONGEST_WORDS};
use crate::vault::opened_project;

pub(crate) struct AgentPrompt;

#[wire(input)]
pub(crate) struct AgentPromptInput {
    conversation: Text<LONGEST_NAME>,
    text: Text<LONGEST_WORDS>,
    /// The one line that stands for a request Atlas wrote.
    shown: Option<Text<LONGEST_WORDS>>,
    author: AuthorAsked,
    /// A plan or an investigation: whatever it would change is asked about.
    reads_only: bool,
    /// It may change the vault's `organization/` folder alone.
    is_on_the_organization: bool,
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AuthorAsked {
    Person,
    Atlas,
}

#[wire(output)]
pub(crate) struct PromptSent {
    turn: TurnId,
}

pub(crate) struct AgentPromptTarget {
    conversation: String,
    request: Request,
    terms: TurnTerms,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AgentPromptFailure {
    ConversationGone,
    Blank,
    TurnOpen,
    NotOpen,
}

#[lists_codes]
impl FailureCode for AgentPromptFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::ConversationGone => "prompt-conversation-gone",
            Self::Blank => "prompt-blank",
            Self::TurnOpen => "prompt-turn-open",
            Self::NotOpen => "prompt-not-open",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::ConversationGone => FailureClass::Changed,
            Self::Blank => FailureClass::Invalid,
            Self::TurnOpen | Self::NotOpen => FailureClass::NotNow,
        }
    }
}

impl Operation for AgentPrompt {
    const NAME: &'static str = "agent_prompt";
    const SUMMARY: &'static str = "Sends an agent a request, which opens a turn.";
}

impl Act for AgentPrompt {
    type Input = AgentPromptInput;
    type Shown = ();
    type Did = PromptSent;
    type Failure = AgentPromptFailure;
}

impl Performs<AgentPrompt> for Conversations {
    type Target = AgentPromptTarget;
    type Seen = ProgramSeen;

    fn offer(&self, input: AgentPromptInput, _: &Budget) -> OfferOf<AgentPrompt, Self> {
        let conversation = input.conversation.as_str().to_string();
        let gone = Halt::Refused(AgentPromptFailure::ConversationGone);
        let held = self.get(&conversation).ok_or(gone)?;
        let seen = held.program_seen();
        let within = if held.fix_id.is_some() {
            Some(Within::FixWorktree)
        } else {
            input.is_on_the_organization.then_some(Within::Organization)
        };
        let project = opened_project(&held.vault);
        let target = AgentPromptTarget {
            conversation,
            request: Request {
                text: input.text.as_str().to_string(),
                shown: input.shown.map(|shown| shown.as_str().to_string()),
                author: Some(match input.author {
                    AuthorAsked::Person => Author::Person,
                    AuthorAsked::Atlas => Author::Atlas,
                }),
            },
            terms: TurnTerms {
                started_by: StartedBy::Person,
                folders: OpenedFolders::new(&held.vault, project.as_deref()),
                work: if input.reads_only {
                    Work::ReadOnly
                } else {
                    Work::Changes
                },
                within,
                tools: TurnTools::default(),
            },
        };
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &AgentPromptTarget) -> Result<ProgramSeen, AgentPromptFailure> {
        let held = self.get(&target.conversation);
        let held = held.map(|held| held.program_seen());
        held.ok_or(AgentPromptFailure::ConversationGone)
    }

    /// Nothing of what was asked: it is the person's words.
    fn recorded(target: &AgentPromptTarget, _: &ProgramSeen) -> Record {
        Record::default().name("conversation", &target.conversation)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, AgentPromptTarget, ProgramSeen>,
    ) -> Became<PromptSent, AgentPromptFailure> {
        let target = cleared.target();
        let Some(held) = self.get(&target.conversation) else {
            return Became::NotDone(AgentPromptFailure::ConversationGone);
        };
        let sent = held
            .handle
            .prompt(target.request.clone(), target.terms.clone());
        match block_on(sent) {
            Ok(Ok(turn)) => Became::Done(PromptSent { turn }),
            Ok(Err(NotSent::Blank)) => Became::NotDone(AgentPromptFailure::Blank),
            Ok(Err(NotSent::TurnOpen)) => Became::NotDone(AgentPromptFailure::TurnOpen),
            Ok(Err(NotSent::NotOpen)) => Became::NotDone(AgentPromptFailure::NotOpen),
            Err(_) => Became::NotDone(AgentPromptFailure::ConversationGone),
        }
    }

    fn claims(targets: &[(AgentPromptTarget, ProgramSeen)]) -> Vec<Claim> {
        let names = targets.iter().map(|(target, _)| &target.conversation);
        names
            .map(|name| Claim::named("requests", name.as_str()))
            .collect()
    }
}
