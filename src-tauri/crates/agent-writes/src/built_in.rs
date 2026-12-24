use serde_json::Value;

use crate::facts::{Asking, Copies, Undo};
use crate::opened_folders::OpenedFolders;
use crate::reads_stay_inside;
use crate::tool_table::{Arguments, ToolRule, Unasked, names_an_opened_folder, rule_of};

/// One tool call of the built-in agent, which names a tool without its server, and the folders it is
/// judged against.
#[derive(Debug, Clone, Copy)]
pub struct ToolCall<'a> {
    pub tool: &'a str,
    pub arguments: &'a Arguments,
    pub opened: &'a OpenedFolders,
}

/// Whether one write of the built-in agent goes at once.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WriteVerdict {
    Applies,
    Waits(Because),
}

/// Why a write waits for the person.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Because {
    /// The rule holds this write.
    Policy,
    AskEveryWrite,
    UndoNotReady,
}

impl ToolCall<'_> {
    /// Whether every path the call names lies in a folder the person opened.
    pub fn reads_opened_folders(&self) -> bool {
        reads_stay_inside(self.arguments, self.opened)
    }

    /// `copies_of` is asked only about a write that nothing else holds.
    pub fn write_verdict(
        &self,
        asking: Asking,
        undo: Undo,
        copies_of: impl FnOnce(&[String]) -> Copies,
    ) -> WriteVerdict {
        if self.is_a_preview() {
            return WriteVerdict::Waits(Because::Policy);
        }
        match (asking, undo) {
            (Asking::EveryWrite, _) => return WriteVerdict::Waits(Because::AskEveryWrite),
            (_, Undo::NotReady) => return WriteVerdict::Waits(Because::UndoNotReady),
            (Asking::ByTheRule, Undo::Ready) => {}
        }
        let is_copied = self.is_allowed()
            && self
                .written_files()
                .is_some_and(|files| copies_of(&files) == Copies::EveryFile);
        if is_copied {
            WriteVerdict::Applies
        } else {
            WriteVerdict::Waits(Because::Policy)
        }
    }

    /// A preview the model asked for writes nothing, so there is nothing to apply.
    pub fn is_a_preview(&self) -> bool {
        self.arguments.get("confirm") == Some(&Value::Bool(false))
    }

    /// Whether the server may be asked what this write would do: it inspects the folder a binding
    /// names, so a named one must be an opened one.
    pub fn may_preview(&self) -> bool {
        !self.binds_an_unnamed_folder()
            && (!self.arguments.contains_key("rootPath")
                || names_an_opened_folder(self.arguments, self.opened))
    }

    /// The vault files the write touches; `None` when its arguments do not name them all, and then
    /// it waits.
    pub fn written_files(&self) -> Option<Vec<String>> {
        match rule_of(self.tool)? {
            ToolRule::Reads => None,
            ToolRule::Writes { files, .. } => files(self.arguments),
        }
    }

    /// A removal never is: the budget belongs to the hosted agents, and the built-in one has no tool
    /// that removes.
    fn is_allowed(&self) -> bool {
        let Some(ToolRule::Writes { unasked, .. }) = rule_of(self.tool) else {
            return false;
        };
        !self.binds_an_unnamed_folder()
            && match unasked {
                Unasked::Always => true,
                Unasked::When(may) => may(self.arguments, self.opened),
                Unasked::WithinBudget { .. } | Unasked::Never => false,
            }
    }

    fn binds_an_unnamed_folder(&self) -> bool {
        self.tool == "connect_project_source"
            && !matches!(self.arguments.get("rootPath"), Some(Value::String(_)))
    }
}
