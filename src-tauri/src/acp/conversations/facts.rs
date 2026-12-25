//! What the disk says of a question, read only once the judge's answer turns on it.

use std::path::PathBuf;
use std::sync::Arc;

use turn_engine::{Judging, RefusedBecause, Says};
use turn_judge::{
    AgentRuns, Call, Fact, HostedCall, JudgeFacts, Known, Mandate, PlainCommand, Request, Verdict,
    judge, turns_on,
};

use crate::acp::session::hosted_agents::HostedAgents;
use crate::vault::{GrantedVault, copies_of};

/// More facts than an answer turns on. A judge that asked one again would never end otherwise.
const MOST_READS: usize = 8;

/// What Atlas's own check says of a document an agent would leave in the vault.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum DocumentCheck {
    /// The request names no document that is checked.
    NotOne,
    /// This one, below the vault: nothing in it is beyond correction.
    Fits(String),
    Refused(RefusedBecause),
    /// Nobody can tell what the write would leave.
    Unread,
}

/// Checks what `call` would leave in the vault at the path given. Another module of the app knows how.
pub(crate) type CheckDocument = Arc<dyn Fn(&str, &HostedCall<'_>) -> DocumentCheck + Send + Sync>;

/// Where the questions of one program are looked at.
#[derive(Clone)]
pub(super) struct FactsOf {
    pub(super) agents: HostedAgents,
    /// The program, as the app's list of running ones names it.
    pub(super) session: String,
    /// The vault as it was opened.
    pub(super) vault: String,
    pub(super) check: CheckDocument,
}

impl FactsOf {
    /// Blocks on the disk. `None` where nobody can read what was asked, so a person decides.
    pub(super) fn found(&self, judging: &Judging) -> Option<Says> {
        judging.put(|request| self.says(judging, request))?
    }

    fn says(&self, judging: &Judging, request: &Request<'_>) -> Option<Says> {
        let checked = match &request.call {
            Call::Hosted(call) => (self.check)(&self.vault, call),
            Call::BuiltIn(_) | Call::TurnRead(_) => DocumentCheck::NotOne,
        };
        let is_unread = checked == DocumentCheck::Unread;
        let fits = match checked {
            DocumentCheck::Refused(because) => return Some(Says::RefusesTheText(because)),
            DocumentCheck::Fits(document) => Some(document),
            DocumentCheck::NotOne | DocumentCheck::Unread => None,
        };
        let mut facts = JudgeFacts {
            undo: judging.turn.undo,
            removals: judging.turn.removals,
            organization_fits: Known::Yes(fits.as_deref()),
            ..JudgeFacts::UNREAD
        };
        let mandate = judging.mandate.as_ref();
        if let Some(mandate) = mandate {
            self.read_what_decides(mandate, request, &mut facts);
        }
        let verdict = judge(mandate, request, &facts);
        // No rule allows a change of a document that nobody could check.
        let is_for_a_person = is_unread && matches!(verdict, Verdict::Allow(_));
        (!is_for_a_person).then_some(Says::Judge(verdict))
    }

    fn read_what_decides(
        &self,
        mandate: &Mandate,
        request: &Request<'_>,
        facts: &mut JudgeFacts<'_>,
    ) {
        for _ in 0..MOST_READS {
            match turns_on(mandate, request, facts) {
                Some(Fact::Place) => facts.place = self.place(request),
                Some(Fact::AgentRuns) => facts.agent_runs = self.agent_runs(),
                Some(Fact::Copies(files)) => {
                    facts.copies = Known::Yes(copies_of(&self.vault, &files));
                }
                // The conversation alone knows how many it removed, and the check above ran.
                Some(Fact::Removals | Fact::OrganizationFits) | None => return,
            }
        }
    }

    fn place(&self, request: &Request<'_>) -> Known<turn_judge::Placed> {
        let Call::Hosted(call) = &request.call else {
            return JudgeFacts::UNREAD.place;
        };
        Known::Yes(match PlainCommand::of(call.kind, call.arguments) {
            Some(command) => self.agents.places_command(&self.session, command),
            None => self.agents.places(&self.session, call.path),
        })
    }

    fn agent_runs(&self) -> Known<AgentRuns> {
        // A vault taken off the list since is no place an agent runs in.
        let vault = GrantedVault::named(&self.vault).map(GrantedVault::into_path);
        let is_there = vault.is_ok_and(|vault: PathBuf| self.agents.runs_in(&self.session, &vault));
        Known::Yes(if is_there {
            AgentRuns::InTheVault
        } else {
            AgentRuns::InAnotherFolder
        })
    }
}
