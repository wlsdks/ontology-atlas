use serde_json::{Map, Value};

use crate::opened_folders::{OpenedFolders, trimmed};
use crate::written_files;

/// The arguments of one call as the agent wrote them.
pub type Arguments = Map<String, Value>;

pub(crate) enum ToolRule {
    Reads,
    /// It writes the agent's own note of its work beside the project, as a to-do list of its program is,
    /// and changes no file of the project or the map.
    OwnNotes,
    Writes {
        unasked: Unasked,
        files: FilesOf,
    },
}

/// The files a write touches, below the vault; `None` when its arguments do not name them all.
type FilesOf = fn(&Arguments) -> Option<Vec<String>>;

/// When a write applies without a card.
pub(crate) enum Unasked {
    Always,
    When(fn(&Arguments, &OpenedFolders) -> bool),
    /// It removes the concept this argument names, and only so many of a turn go without a card.
    WithinBudget {
        removed: &'static str,
        when: fn(&Arguments) -> bool,
    },
    Never,
}

/// What each tool of the Atlas server may do without a card, one line for each tool. A tool with no
/// line asks.
pub(crate) fn rule_of(tool: &str) -> Option<ToolRule> {
    use Unasked::{Always, Never, When, WithinBudget};
    let (unasked, files): (Unasked, FilesOf) = match tool {
        "analyze_repo_structure"
        | "compile_ontology"
        | "connection_info"
        | "find_backlinks"
        | "find_neighbors"
        | "find_path"
        | "get_concept"
        | "get_concepts"
        | "get_constellation"
        | "index_project"
        | "infer_imports"
        | "inspect_architecture"
        | "list_concepts"
        | "list_kinds"
        | "query_ontology"
        | "read_source"
        | "validate_vault"
        | "validate_wiki" => return Some(ToolRule::Reads),
        "start_ticket" | "update_ticket" => return Some(ToolRule::OwnNotes),
        "add_concept" | "add_relation" | "disconnect_project_source" | "remove_relation" => {
            (Always, written_files::unnamed)
        }
        "add_concepts" => (Always, written_files::of_concepts),
        "add_relations" => (Always, written_files::of_relations),
        "connect_project_source" => (When(binds_an_opened_folder), written_files::of_a_binding),
        "finalize_project_meaning" => (Always, written_files::of_a_meaning),
        "patch_concept" => (When(keeps_every_body), written_files::of_a_patch),
        // `overwrite` deletes the concept already at the new slug, so it asks as a deletion does.
        "rename_concept" => (
            When(|arguments, _| is_off(arguments, "overwrite")),
            written_files::unnamed,
        ),
        // `force` deletes a concept others still point at.
        "delete_concept" => (
            WithinBudget {
                removed: "slug",
                when: |arguments| is_off(arguments, "force"),
            },
            written_files::unnamed,
        ),
        "merge_concepts" => (
            WithinBudget {
                removed: "fromSlug",
                when: |_| true,
            },
            written_files::unnamed,
        ),
        // The first rewrites the repository's instruction file, outside the vault. The others are
        // retired: the server lists none of them and still answers an agent that kept a name.
        "absorb_document"
        | "find_evidence"
        | "find_orphans"
        | "git_history"
        | "git_snapshot"
        | "git_status"
        | "list_constellations"
        | "query_concepts"
        | "reclassify_concept"
        | "replace_relation" => (Never, written_files::unnamed),
        _ => return None,
    };
    Some(ToolRule::Writes { unasked, files })
}

fn is_off(arguments: &Arguments, switch: &str) -> bool {
    matches!(arguments.get(switch), None | Some(Value::Bool(false)))
}

pub(crate) fn is_confirmed(arguments: &Arguments) -> bool {
    arguments.get("confirm") == Some(&Value::Bool(true))
}

/// A bound code folder lets its files be read without a card, so a binding passes only when it names
/// an opened folder exactly: an unnamed root is inferred and may be any folder above the vault. A
/// proposal writes nothing but inspects the folder it names, so a named one must be opened too.
fn binds_an_opened_folder(arguments: &Arguments, opened: &OpenedFolders) -> bool {
    (!is_confirmed(arguments) && !arguments.contains_key("rootPath"))
        || names_an_opened_folder(arguments, opened)
}

pub(crate) fn names_an_opened_folder(arguments: &Arguments, opened: &OpenedFolders) -> bool {
    matches!(arguments.get("rootPath"), Some(Value::String(root)) if opened.is_one(root))
}

/// A patch that blanks a body, alone or as any row of a batch, erases what a person wrote.
fn keeps_every_body(arguments: &Arguments, _: &OpenedFolders) -> bool {
    let blanks = |body: Option<&Value>| matches!(body, Some(Value::String(body)) if trimmed(body).is_empty());
    let rows = arguments.get("patches").and_then(Value::as_array);
    !blanks(arguments.get("body"))
        && !rows
            .into_iter()
            .flatten()
            .any(|row| blanks(row.get("body")))
}

#[cfg(test)]
#[path = "tool_table_tests.rs"]
mod tests;
