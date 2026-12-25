//! What each tool call of a turn may do, asked of the one rule (`agent-writes`) with the facts the
//! app holds. The page is asked one thing, at the moment it counts: whether the person wants to be
//! asked before every write. Its silence lets nothing pass.

use std::time::Duration;

use agent_writes::{Arguments, Asking, Because, ToolCall, Undo, WriteVerdict};

use super::notice::failure_code;
use super::ordered_json::{self, Json};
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

    /// `None`: the turn was stopped.
    fn write_verdict(&mut self, call: &ToolCall<'_>, tell: &mut Tell<'_>) -> Option<WriteVerdict> {
        // A preview applies whatever the setting is: never.
        let asking = if call.is_a_preview() {
            Asking::EveryWrite
        } else {
            self.asking(tell)?
        };
        let undo = self.undo.as_ref().map_or(Undo::NotReady, |_| Undo::Ready);
        let verdict = call.write_verdict(asking, undo, |files| {
            self.folder_side.copies_of(self.vault_path, files)
        });
        let Some(record) = self
            .undo
            .as_mut()
            .filter(|_| verdict == WriteVerdict::Applies)
        else {
            return Some(verdict);
        };
        record.before_write();
        self.write = Write::Running;
        // Reading the folder takes a while, and the switch may have been turned on meanwhile.
        match self.asking(tell)? {
            Asking::ByTheRule => Some(WriteVerdict::Applies),
            Asking::EveryWrite => {
                self.landed();
                Some(WriteVerdict::Waits(Because::AskEveryWrite))
            }
        }
    }
}

/// The arguments as the tool server reads them.
fn arguments_of(args: &Json) -> Option<Arguments> {
    serde_json::from_str(&ordered_json::to_text(args)).ok()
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
        let Some(arguments) = arguments_of(question.args) else {
            return Some(GateAnswer::refusing(question.gate));
        };
        let opened = self.folder_side.opened_folders(self.vault_path);
        let call = ToolCall {
            tool: question.name,
            arguments: &arguments,
            opened: &opened,
        };
        if question.gate == ToolGate::Read {
            return Some(GateAnswer::Read {
                send: call.reads_opened_folders(),
            });
        }
        let may_preview = question.previews && call.may_preview();
        let verdict = self.write_verdict(&call, tell)?;
        if let WriteVerdict::Waits(because) = verdict {
            tell(AgentTurnEventBody::WriteWaits {
                call_id: question.call_id.to_string(),
                because: because.into(),
                files: call.written_files(),
            });
        }
        Some(GateAnswer::Write {
            apply: verdict == WriteVerdict::Applies,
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

impl From<Because> for WaitsBecause {
    fn from(because: Because) -> Self {
        match because {
            Because::Policy => Self::Policy,
            Because::AskEveryWrite => Self::AskEveryWrite,
            Because::UndoNotReady => Self::UndoNotReady,
        }
    }
}

#[cfg(test)]
#[path = "write_gate_tests.rs"]
mod tests;
