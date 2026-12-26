//! What a call of Claude Code does, as a line of the conversation says it.

use agent_talk::program::ToolGiven;
use agent_talk::{Does, LineCount, Step};
use atlas_contract::Count;
use serde_json::{Map, Value};

use crate::on_a_line::{OnALine, concepts_named};

/// The names under which a tool is given the one file or folder it works on.
const FILE_FIELDS: [&str; 3] = ["file_path", "notebook_path", "path"];
/// Two texts whose lines make more pairs are not compared.
const MOST_COMPARED: usize = 4_000_000;

pub(super) fn step(given: &ToolGiven<'_>, is_atlas: bool) -> Step {
    let ToolGiven {
        tool,
        input,
        places,
    } = *given;
    let text = |name: &str| input.get(name).and_then(Value::as_str);
    let files = FILE_FIELDS.iter().filter_map(|name| text(name));
    let mut line = OnALine::default();
    let concepts = is_atlas.then(|| concepts_named(input)).flatten();
    // The `path` of a concept is of the code it stands for, which the call leaves as it is.
    let files = match &concepts {
        Some(_) => Vec::new(),
        None => files.map(|file| line.short(&places(file))).collect(),
    };
    let command = text("command").map(|text| line.short(text));
    let described = concepts.as_deref().or_else(|| text("description"));
    let description = described.map(|text| line.short(text));
    Step {
        tool: tool.to_owned(),
        is_atlas,
        does: does(tool),
        files,
        command,
        description,
        is_cut: line.is_cut,
        changed: (tool == "Edit").then(|| edited(input)).flatten(),
        helper: None,
    }
}

/// `mcp__<server>__<tool>`
pub(super) fn is_tool_of(tool: &str, server: &str) -> bool {
    let of_a_server = tool.strip_prefix("mcp__");
    let named = of_a_server.and_then(|named| named.strip_prefix(server));
    let named = named.and_then(|named| named.strip_prefix("__"));
    named.is_some_and(|tool| !tool.is_empty())
}

fn does(tool: &str) -> Does {
    match tool {
        "Read" | "WebFetch" => Does::Read,
        "Grep" | "Glob" | "LS" | "WebSearch" | "ToolSearch" => Does::Search,
        "Edit" | "MultiEdit" | "Write" | "NotebookEdit" => Does::Change,
        "Bash" | "PowerShell" => Does::Run,
        "Agent" | "Task" => Does::Agent,
        _ => Does::Other,
    }
}

/// None as well for one that changes every place it finds, whose number is not told. A file written
/// whole does not say what stood there before.
fn edited(input: &Map<String, Value>) -> Option<LineCount> {
    if input.get("replace_all").and_then(Value::as_bool) == Some(true) {
        return None;
    }
    let before: Vec<&str> = input.get("old_string")?.as_str()?.lines().collect();
    let after: Vec<&str> = input.get("new_string")?.as_str()?.lines().collect();
    let same = lines_in_both(&before, &after)?;
    let of = |all: usize| Count::of((all - same) as u64);
    Some(LineCount {
        added: of(after.len()),
        removed: of(before.len()),
    })
}

/// How many lines stand in both in the same order.
fn lines_in_both(before: &[&str], after: &[&str]) -> Option<usize> {
    if before.len().checked_mul(after.len())? > MOST_COMPARED {
        return None;
    }
    // For each end of `after`, the most that were found up to it.
    let mut found = vec![0_usize; after.len()];
    for line in before {
        let (mut left, mut diagonal) = (0, 0);
        for (above, other) in found.iter_mut().zip(after) {
            let here = if line == other {
                diagonal + 1
            } else {
                left.max(*above)
            };
            diagonal = *above;
            *above = here;
            left = here;
        }
    }
    Some(found.last().copied().unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn counted(before: &str, after: &str) -> Option<(u64, u64)> {
        let input = json!({ "old_string": before, "new_string": after });
        let counted = edited(input.as_object()?)?;
        Some((counted.added.get(), counted.removed.get()))
    }

    #[test]
    fn an_edit_counts_only_the_lines_that_are_not_in_both() {
        assert_eq!(counted("a\nb\nc", "a\nx\nc\nd"), Some((2, 1)));
        assert_eq!(counted("a", "a"), Some((0, 0)));
        assert_eq!(counted("", "a\nb"), Some((2, 0)));
        assert_eq!(counted("a\nb", ""), Some((0, 2)));
        assert_eq!(counted("b\na", "a\nb\na"), Some((1, 0)));
        let long = "a\n".repeat(3_000);
        assert_eq!(counted(&long, &long), None);
    }
}
