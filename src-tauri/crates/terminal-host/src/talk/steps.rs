use agent_talk::{Brief, Does, HelperAgent, LineCount, Step, Wanted};
use atlas_contract::Count;
use serde_json::{Map, Value};

use crate::tool_words::as_json;
use crate::work_folder::WorkFolder;

/// The names under which a tool is given the one file or folder it works on.
const FILE_FIELDS: [&str; 3] = ["file_path", "notebook_path", "path"];
/// Two texts whose lines make more pairs are not compared.
const MOST_COMPARED: usize = 4_000_000;
/// Of one text on a line. More than a person reads there, and as long as a path may be.
const LONGEST_ON_A_LINE: usize = 4 * 1024;

pub(super) fn step(
    tool: &str,
    input: &Map<String, Value>,
    place: &WorkFolder,
    helper: Option<HelperAgent>,
) -> Step {
    let text = |name: &str| input.get(name).and_then(Value::as_str);
    let files = FILE_FIELDS.iter().filter_map(|name| text(name));
    let mut is_cut = false;
    let mut short = |text: &str| {
        let end = text.floor_char_boundary(LONGEST_ON_A_LINE);
        is_cut |= end < text.len();
        text.get(..end).unwrap_or_default().to_owned()
    };
    let files = files.map(|file| short(&place.name(file))).collect();
    let command = text("command").map(&mut short);
    let description = text("description").map(&mut short);
    Step {
        tool: tool.to_owned(),
        does: does(tool),
        files,
        command,
        description,
        is_cut,
        changed: (tool == "Edit").then(|| edited(input)).flatten(),
        helper,
    }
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

pub(super) fn brief(what: &Wanted, step: impl FnOnce() -> Step) -> Brief {
    match what {
        Wanted::Plan { plan } => Brief::Plan { plan: plan.clone() },
        Wanted::Choice { questions } => Brief::Choice {
            questions: questions.clone(),
        },
        _ => Brief::Leave { step: step() },
    }
}

/// What a tool gave back as a person would read it: what a command printed, a text, or else all of it.
pub(super) fn returned(response: Value) -> String {
    let printed = |name: &str| response.get(name).and_then(Value::as_str);
    if let Some(out) = printed("stdout") {
        let parts = [out, printed("stderr").unwrap_or_default()];
        let parts = parts.into_iter().filter(|part| !part.is_empty());
        return parts.collect::<Vec<_>>().join("\n");
    }
    match response {
        Value::String(text) => text,
        other => as_json(&other),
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

    #[test]
    fn an_edit_of_every_place_and_a_whole_file_are_not_counted() {
        let place = WorkFolder::of(std::path::Path::new("/work"));
        let edit = json!({
            "file_path": "/work/a", "old_string": "a", "new_string": "b", "replace_all": true
        });
        let write = json!({ "file_path": "/work/b", "content": "a" });
        for (tool, input, file) in [("Edit", edit, "a"), ("Write", write, "b")] {
            let step = step(tool, input.as_object().unwrap(), &place, None);
            assert!(step.changed.is_none() && step.does == Does::Change);
            assert_eq!(step.files, [file]);
        }
    }
}
