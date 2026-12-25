//! What each tool call of a turn may do, asked of the one rule (`turn-judge`) with the facts the
//! app holds. The page is asked one thing, at the moment it counts: whether the person wants to be
//! asked before every write. Its silence lets nothing pass.

use std::time::Duration;

use turn_judge::{
    AgentRuns, Arguments, Asked, Asking, Because, BuiltInCall, Call, Fact, JudgeFacts, Known,
    ListedAs, Mandate, Narrowing, Question, Request, StartedBy, TurnId, TurnStart, TurnTools, Undo,
    Verdict, Work, judge, turns_on,
};

use super::notice::failure_code;
use super::ordered_json;
use super::protocol::{AgentTurnEventBody, ToolGate, WaitsBecause};
use super::rounds::{Gate, Tell};
use super::tool_branches::{GateAnswer, GateQuestion};
use crate::llm::folder_side::{FolderSide, TurnUndo};

/// How the page says whether Ask before every write is on.
pub(super) trait AskedPage {
    /// Set before the question leaves, so an answer can never arrive first.
    fn expect_answer(&self, question: u32);
    /// Every write is asked about when no answer came `within` this. `None`: the turn was stopped
    /// while it waited.
    fn wait_answer(&self, question: u32, within: Duration) -> Option<Asking>;
}

/// How long the page has to say whether the setting is on, which it holds in memory. One that hangs
/// costs a card.
pub(super) const ANSWER_WITHIN: Duration = Duration::from_secs(10);

pub(super) struct WriteGate<'a> {
    page: &'a dyn AskedPage,
    answer_within: Duration,
    folder_side: &'a dyn FolderSide,
    vault_path: &'a str,
    conversation: &'a str,
    undo: Option<Box<dyn TurnUndo>>,
    write: Write,
    questions: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Write {
    None,
    Running,
}

impl<'a> WriteGate<'a> {
    pub(super) fn new(
        page: &'a dyn AskedPage,
        answer_within: Duration,
        folder_side: &'a dyn FolderSide,
        vault_path: &'a str,
        conversation: &'a str,
    ) -> Self {
        Self {
            page,
            answer_within,
            folder_side,
            vault_path,
            conversation,
            undo: None,
            write: Write::None,
            questions: 0,
        }
    }

    fn asking(&mut self, tell: &mut Tell<'_>) -> Option<Asking> {
        self.questions += 1;
        self.page.expect_answer(self.questions);
        tell(AgentTurnEventBody::SettingAsked {
            question: self.questions,
        });
        self.page.wait_answer(self.questions, self.answer_within)
    }

    /// Made anew for each call from the folders opened then; the setting is asked for apart.
    fn mandate(&self) -> Mandate {
        Mandate::new(TurnStart {
            turn: TurnId {
                conversation: self.conversation.to_string(),
                // One gate serves one turn, and no proof leaves it.
                turn: String::new(),
            },
            started_by: StartedBy::Person,
            folders: self.folder_side.opened_folders(self.vault_path),
            asking: Asking::ByTheRule,
            work: Work::Changes,
            within: None,
            tools: TurnTools::default(),
        })
    }

    /// Narrows `mandate` when every write is asked about now. `None`: the turn was stopped.
    fn obey_the_setting(&mut self, mandate: &mut Mandate, tell: &mut Tell<'_>) -> Option<()> {
        if self.asking(tell)? == Asking::EveryWrite {
            mandate.narrow(Narrowing::AskEveryWrite);
        }
        Some(())
    }

    /// `None`: the turn was stopped.
    fn write_verdict(
        &mut self,
        mut mandate: Mandate,
        call: BuiltInCall<'_>,
        asked: Asked<'_>,
        tell: &mut Tell<'_>,
    ) -> Option<Verdict> {
        // A preview applies whatever the setting is: never.
        if !call.is_a_preview() {
            self.obey_the_setting(&mut mandate, tell)?;
        }
        let request = Request {
            question: Question::OfItsOwnTurn(asked),
            call: Call::BuiltIn(call),
        };
        let mut facts = JudgeFacts {
            agent_runs: Known::Yes(AgentRuns::InTheVault),
            undo: Known::Yes(self.undo.as_ref().map_or(Undo::NotReady, |_| Undo::Ready)),
            ..JudgeFacts::UNREAD
        };
        if let Some(Fact::Copies(files)) = turns_on(&mandate, &request, &facts) {
            facts.copies = Known::Yes(self.folder_side.copies_of(self.vault_path, &files));
        }
        let verdict = judge(Some(&mandate), &request, &facts);
        let (Verdict::Allow(proof), Some(record)) = (&verdict, self.undo.as_mut()) else {
            return Some(verdict);
        };
        record.before_write();
        self.write = Write::Running;
        // Reading the folder takes a while, and the switch may have been turned on meanwhile.
        self.obey_the_setting(&mut mandate, tell)?;
        if !proof.is_stale(&mandate) {
            return Some(verdict);
        }
        self.landed();
        Some(judge(Some(&mandate), &request, &facts))
    }
}

impl Gate for WriteGate<'_> {
    fn open(&mut self, tell: &mut Tell<'_>) {
        let begun = self
            .folder_side
            .begin_undo(self.vault_path, self.conversation);
        let unavailable = match begun {
            Ok(undo) => {
                self.undo = Some(undo);
                None
            }
            Err(error) => Some(
                failure_code(&error)
                    .unwrap_or("store-unavailable")
                    .to_string(),
            ),
        };
        tell(AgentTurnEventBody::UndoOpened { unavailable });
    }

    fn ask(&mut self, question: &GateQuestion<'_>, tell: &mut Tell<'_>) -> Option<GateAnswer> {
        let shown = ordered_json::to_text(question.args);
        // The arguments as the tool server reads them.
        let Ok(arguments) = serde_json::from_str::<Arguments>(&shown) else {
            return Some(GateAnswer::refusing(question.gate));
        };
        let mandate = self.mandate();
        let call = BuiltInCall {
            tool: question.name,
            listed_as: match question.gate {
                ToolGate::Read => ListedAs::Reads,
                ToolGate::Write => ListedAs::Writes,
            },
            arguments: &arguments,
        };
        let asked = Asked {
            id: question.call_id,
            shown: &shown,
        };
        if question.gate == ToolGate::Read {
            let request = Request {
                question: Question::OfItsOwnTurn(asked),
                call: Call::BuiltIn(call),
            };
            let verdict = judge(Some(&mandate), &request, &JudgeFacts::UNREAD);
            return Some(GateAnswer::Read {
                send: matches!(verdict, Verdict::Allow(_)),
            });
        }
        let may_preview = question.previews && call.may_preview(&mandate);
        let verdict = self.write_verdict(mandate, call, asked, tell)?;
        if let Some(because) = waits_because(&verdict) {
            tell(AgentTurnEventBody::WriteWaits {
                call_id: question.call_id.to_string(),
                because,
                files: call.written_files(),
            });
        }
        Some(GateAnswer::Write {
            apply: matches!(verdict, Verdict::Allow(_)),
            may_preview,
        })
    }

    fn landed(&mut self) {
        if self.write == Write::Running
            && let Some(undo) = &mut self.undo
        {
            undo.after_write();
        }
        self.write = Write::None;
    }
}

/// What the card says of a write that does not go; `None` when it goes.
const fn waits_because(verdict: &Verdict) -> Option<WaitsBecause> {
    match verdict {
        Verdict::Allow(_) => None,
        Verdict::AskPerson(Because::AskEveryWrite) => Some(WaitsBecause::AskEveryWrite),
        Verdict::AskPerson(Because::UndoNotReady { .. }) => Some(WaitsBecause::UndoNotReady),
        Verdict::AskPerson(_) | Verdict::Refuse(_) => Some(WaitsBecause::Policy),
    }
}

#[cfg(test)]
#[path = "write_gate_tests.rs"]
mod tests;
