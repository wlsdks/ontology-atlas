use serde_json::Value;

use crate::judge::Change;
use crate::mandate::Mandate;
use crate::opened_folders::OpenedFolders;
use crate::reads_stay_inside;
use crate::tool_table::{Arguments, ToolRule, Unasked, names_an_opened_folder, rule_of};

/// What the tool server says of a tool. The rule must agree before a write goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ListedAs {
    Reads,
    Writes,
}

/// One tool call of the built-in agent, which names a tool without its server.
#[derive(Debug, Clone, Copy)]
pub struct BuiltInCall<'a> {
    pub tool: &'a str,
    pub listed_as: ListedAs,
    pub arguments: &'a Arguments,
}

impl BuiltInCall<'_> {
    /// A preview the model asked for writes nothing, so there is nothing to apply.
    pub fn is_a_preview(&self) -> bool {
        self.arguments.get("confirm") == Some(&Value::Bool(false))
    }

    /// Whether the server may be asked what this write would do: it inspects the folder a binding
    /// names, so a named one must be an opened one.
    pub fn may_preview(&self, mandate: &Mandate) -> bool {
        !self.binds_an_unnamed_folder()
            && (!self.arguments.contains_key("rootPath")
                || names_an_opened_folder(self.arguments, mandate.folders()))
    }

    /// The vault files the write touches; `None` when its arguments do not name them all, and then
    /// it waits.
    pub fn written_files(&self) -> Option<Vec<String>> {
        match rule_of(self.tool)? {
            ToolRule::Reads | ToolRule::OwnNotes => None,
            ToolRule::Writes { files, .. } => files(self.arguments),
        }
    }

    pub(crate) fn is_listed_as_a_read(&self) -> bool {
        self.listed_as == ListedAs::Reads
    }

    /// Whether every path the call names lies in a folder the person opened.
    pub(crate) fn reads_opened_folders(&self, opened: &OpenedFolders) -> bool {
        reads_stay_inside(self.arguments, opened)
    }

    pub(crate) fn change(&self, opened: &OpenedFolders) -> Option<Change> {
        let copied = self
            .is_allowed(opened)
            .then(|| self.written_files())
            .flatten()?;
        Some(Change {
            target: self.tool.to_string(),
            removes: None,
            copied,
        })
    }

    /// A removal never is: the budget belongs to the hosted agents, and the built-in one has no tool
    /// that removes.
    fn is_allowed(&self, opened: &OpenedFolders) -> bool {
        let Some(ToolRule::Writes { unasked, .. }) = rule_of(self.tool) else {
            return false;
        };
        !self.binds_an_unnamed_folder()
            && match unasked {
                Unasked::Always => true,
                Unasked::When(may) => may(self.arguments, opened),
                Unasked::WithinBudget { .. } | Unasked::Never => false,
            }
    }

    fn binds_an_unnamed_folder(&self) -> bool {
        self.tool == "connect_project_source"
            && !matches!(self.arguments.get("rootPath"), Some(Value::String(_)))
    }
}
