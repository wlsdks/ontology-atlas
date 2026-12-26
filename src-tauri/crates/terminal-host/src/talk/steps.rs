use agent_talk::{Brief, Does, HelperAgent, LineCount, Step, Wanted};
use atlas_contract::Count;
use serde_json::{Map, Value};

use super::report::ServerOfTool;
use crate::tool_words::as_json;
use crate::work_folder::WorkFolder;

/// What of a run its reports are read by.
pub(super) struct OfRun {
    pub(super) folder: WorkFolder,
    /// The name Atlas's server has in this run alone. `None` where the run was handed none.
    pub(super) atlas_server: Option<String>,
    /// Until it was heard of, or is known to have never begun.
    pub(super) begins: Option<Begins>,
    pub(super) offers: Offers,
}

/// Whether the person may answer a question with what Claude Code offers beside it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Offers {
    ArePassedOn,
    /// They stand in the terminal, as those of a task do.
    AreLeftOut,
}

/// How a run was to begin whose opener is told where it never did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Begins {
    Anew,
    GoesOn,
}

impl OfRun {
    /// A name can be taken by a server somebody else set up. Where Claude Code says the server is from decides.
    pub(super) fn is_atlas(&self, tool: &str, server: Option<&ServerOfTool>) -> bool {
        server.is_some_and(ServerOfTool::is_handed_to_the_run) && self.is_named_as_atlas(tool)
    }

    pub(super) fn is_named_as_atlas(&self, tool: &str) -> bool {
        let of_a_server = tool.strip_prefix("mcp__").zip(self.atlas_server.as_deref());
        let named = of_a_server.and_then(|(named, server)| named.strip_prefix(server));
        let named = named.and_then(|named| named.strip_prefix("__"));
        named.is_some_and(|tool| !tool.is_empty())
    }
}

/// The names under which a tool is given the one file or folder it works on.
const FILE_FIELDS: [&str; 3] = ["file_path", "notebook_path", "path"];
/// Two texts whose lines make more pairs are not compared.
const MOST_COMPARED: usize = 4_000_000;
/// Of one text on a line. More than a person reads there, and as long as a path may be.
const LONGEST_ON_A_LINE: usize = 4 * 1024;

pub(super) fn step(
    tool: &str,
    input: &Map<String, Value>,
    server: Option<&ServerOfTool>,
    run: &OfRun,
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
    let is_atlas = run.is_atlas(tool, server);
    let concepts = is_atlas.then(|| concepts_named(input)).flatten();
    // The `path` of a concept is of the code it stands for, which the call leaves as it is.
    let files = match &concepts {
        Some(_) => Vec::new(),
        None => files.map(|file| short(&run.folder.name(file))).collect(),
    };
    let command = text("command").map(&mut short);
    let described = concepts.as_deref().or_else(|| text("description"));
    let description = described.map(&mut short);
    Step {
        tool: tool.to_owned(),
        is_atlas,
        does: does(tool),
        files,
        command,
        description,
        is_cut,
        changed: (tool == "Edit").then(|| edited(input)).flatten(),
        helper,
    }
}

/// The concepts that a call of Atlas's tools is about, by the names the map has for them.
fn concepts_named(input: &Map<String, Value>) -> Option<String> {
    const LISTS: [&str; 3] = ["concepts", "patches", "relations"];
    const NAMES: [&str; 8] = [
        "slug",
        "fromSlug",
        "intoSlug",
        "oldSlug",
        "newSlug",
        "from",
        "to",
        "projectSlug",
    ];
    let text = |of: &Map<String, Value>, name: &str| Some(of.get(name)?.as_str()?.to_owned());
    let listed = LISTS.iter().filter_map(|list| input.get(*list)?.as_array());
    let rows = [input]
        .into_iter()
        .chain(listed.flatten().filter_map(Value::as_object));
    let named = rows.flat_map(|row| {
        let names: Vec<String> = NAMES.iter().filter_map(|name| text(row, name)).collect();
        if names.is_empty() {
            text(row, "title").into_iter().collect()
        } else {
            names
        }
    });
    let named: Vec<String> = named.collect();
    (!named.is_empty()).then(|| named.join(", "))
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
    fn only_the_name_of_this_very_run_makes_a_tool_atlas_s() {
        let of = |atlas_server: Option<&str>, tool: &str| {
            let folder = WorkFolder::of(std::path::Path::new("/work"));
            let atlas_server = atlas_server.map(str::to_owned);
            OfRun {
                folder,
                atlas_server,
                begins: None,
                offers: Offers::AreLeftOut,
            }
            .is_named_as_atlas(tool)
        };
        let ours = Some("atlas-vault-0f3a");
        assert!(of(ours, "mcp__atlas-vault-0f3a__add_concept"));
        for other in [
            "mcp__atlas-vault__add_concept",
            "mcp__atlas-vault-0f3a",
            "mcp__atlas-vault-0f3a__",
            "mcp__atlas-vault-0f3ab__add_concept",
            "atlas-vault-0f3a__add_concept",
            "Edit",
        ] {
            assert!(!of(ours, other), "{other}");
        }
        assert!(!of(None, "mcp__atlas-vault__add_concept"));
    }

    #[test]
    fn an_edit_of_every_place_and_a_whole_file_are_not_counted() {
        let run = OfRun {
            folder: WorkFolder::of(std::path::Path::new("/work")),
            atlas_server: None,
            begins: None,
            offers: Offers::AreLeftOut,
        };
        let edit = json!({
            "file_path": "/work/a", "old_string": "a", "new_string": "b", "replace_all": true
        });
        let write = json!({ "file_path": "/work/b", "content": "a" });
        for (tool, input, file) in [("Edit", edit, "a"), ("Write", write, "b")] {
            let step = step(tool, input.as_object().unwrap(), None, &run, None);
            assert!(step.changed.is_none() && step.does == Does::Change);
            assert_eq!(step.files, [file]);
        }
    }
}
