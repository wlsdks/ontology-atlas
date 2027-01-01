//! A call as Claude Code tells of it before it runs, in the words of the judge
//! (<https://code.claude.com/docs/en/hooks>).

use serde_json::{Map, Value};
use turn_judge::{AgentAsks, CallDoes, ServerFrom};
use wiki_pages::{ToolWrite, proposed_page_text};

/// How it calls each place where a server is set up for more than one run.
const FOR_MORE_THAN_A_RUN: [&str; 7] = [
    "user",
    "project",
    "local",
    "managed",
    "enterprise",
    "claudeai",
    "plugin",
];
const PLANS: &str = "plan";

pub fn does(tool: &str, input: &Map<String, Value>, mode: Option<&str>) -> CallDoes {
    match tool {
        "Read"
        | "Grep"
        | "Glob"
        | "LS"
        | "NotebookRead"
        | "WebFetch"
        | "WebSearch"
        | "ToolSearch"
        | "TodoWrite"
        | "TodoRead"
        | "TaskCreate"
        | "TaskUpdate"
        | "TaskGet"
        | "TaskList"
        | "TaskOutput"
        | "TaskStop"
        | "BashOutput"
        | "KillShell"
        | "Agent"
        | "Task"
        | "AskUserQuestion"
        | "EnterPlanMode"
        | "ExitPlanMode"
        | "ListMcpResourcesTool"
        | "ReadMcpResourceTool" => CallDoes::Reads,
        "Edit" | "Write" | "MultiEdit" if mode == Some(PLANS) && is_a_plan(input) => {
            CallDoes::WritesItsPlan
        }
        "Edit" | "Write" | "MultiEdit" | "NotebookEdit" => CallDoes::Writes,
        // A skill may run commands as it is loaded, before any call of its own.
        "Bash" | "PowerShell" | "Monitor" | "REPL" | "Skill" => CallDoes::Runs,
        _ => CallDoes::NotKnown,
    }
}

/// The file a tool that writes one is given.
pub fn written_file<'a>(tool: &str, input: &'a Map<String, Value>) -> Option<&'a str> {
    let file = match tool {
        "Edit" | "Write" | "MultiEdit" => "file_path",
        "NotebookEdit" => "notebook_path",
        _ => return None,
    };
    input.get(file)?.as_str()
}

/// Whether a command names `rm` or `mv`, wherever in it: one may start the other.
pub fn removes_or_moves(input: &Map<String, Value>) -> bool {
    let command = input.get("command").and_then(Value::as_str);
    let is_of_a_name = |letter: char| letter.is_alphanumeric() || "/._-".contains(letter);
    let mut words = command
        .unwrap_or_default()
        .split(|letter| !is_of_a_name(letter));
    words.any(|word| matches!(word.rsplit('/').next(), Some("rm" | "mv")))
}

const ENDS_OF_A_COMMAND: [char; 4] = [';', '|', '&', '\n'];

fn words(text: &str) -> Vec<&str> {
    let ends = |letter: char| letter.is_whitespace() || "'\"`()<>;|&=".contains(letter);
    text.split(ends).filter(|word| !word.is_empty()).collect()
}

fn runs(words: &[&str], programs: &[&str]) -> bool {
    let mut names = words.iter().filter_map(|word| word.rsplit('/').next());
    names.any(|name| programs.contains(&name))
}

/// What `rm` and `mv` take away in a command, each word of it as it stands there.
pub fn taken_away(input: &Map<String, Value>) -> Vec<&str> {
    let command = input.get("command").and_then(Value::as_str);
    let each = command.unwrap_or_default().split(ENDS_OF_A_COMMAND);
    each.map(words)
        .filter(|words| runs(words, &["rm", "mv"]))
        .flat_map(|mut words| {
            if runs(&words, &["mv"]) {
                words.pop();
            }
            words
        })
        .collect()
}

/// The folders a command goes to before it runs the rest.
pub fn goes_to(input: &Map<String, Value>) -> Vec<&str> {
    let command = input.get("command").and_then(Value::as_str);
    let each = command.unwrap_or_default().split(ENDS_OF_A_COMMAND);
    each.map(words)
        .filter(|words| words.first() == Some(&"cd"))
        .filter_map(|words| words.get(1).copied())
        .collect()
}

/// Whether a command removes, moves or writes what one of its words names, as far as its text shows: a
/// script it starts is not seen. `is_it` is asked of each word that may be a path.
pub fn changes_what_it_names(input: &Map<String, Value>, is_it: &dyn Fn(&str) -> bool) -> bool {
    const TAKES_OR_WRITES: [&str; 7] = ["rm", "mv", "rmdir", "unlink", "truncate", "tee", "touch"];
    const EDITS_IN_PLACE: [&str; 2] = ["sed", "perl"];
    const WRITES_THE_LAST: [&str; 4] = ["cp", "ln", "install", "rsync"];
    let command = input.get("command").and_then(Value::as_str);
    let command = command.unwrap_or_default();
    let all = words(command);
    let in_place = |word: &&str| {
        word.strip_prefix('-').is_some_and(|flags| {
            flags.starts_with("-in-place") || (!flags.starts_with('-') && flags.contains('i'))
        })
    };
    let changes_any =
        runs(&all, &TAKES_OR_WRITES) || (runs(&all, &EDITS_IN_PLACE) && all.iter().any(in_place));
    if changes_any && all.iter().any(|word| is_it(word)) {
        return true;
    }
    let redirected = command.split('>').skip(1).any(|after| {
        let to = after.trim_start_matches(['|', '&', ' ', '\t']);
        // The whole of a quoted name is asked of by its first word.
        words(to).first().is_some_and(|word| is_it(word))
    });
    redirected
        || command.split(ENDS_OF_A_COMMAND).any(|one| {
            let words = words(one);
            runs(&words, &WRITES_THE_LAST) && words.last().is_some_and(|word| is_it(word))
        })
}

/// What stands in the file once the tool wrote, where `now` stands there. `None` where nobody can tell.
pub fn text_after(tool: &str, input: &Map<String, Value>, now: Option<&str>) -> Option<String> {
    if tool != "MultiEdit" {
        return edited(input, now);
    }
    let mut edits = input.get("edits")?.as_array()?.iter();
    let first = edited(edits.next()?.as_object()?, now)?;
    edits.try_fold(first, |text, edit| edited(edit.as_object()?, Some(&text)))
}

fn edited(input: &Map<String, Value>, now: Option<&str>) -> Option<String> {
    let text = |name: &str| input.get(name).and_then(Value::as_str);
    let as_given = |old: Option<&str>, new: Option<&str>| {
        let write = ToolWrite {
            content: text("content"),
            old_string: old,
            new_string: new,
            replace_all: input.get("replace_all").and_then(Value::as_bool) == Some(true),
        };
        proposed_page_text(&write, now)
    };
    let (old, new) = (text("old_string"), text("new_string"));
    as_given(old, new).or_else(|| {
        // It is given a file without the first letter of each of these line ends.
        now.filter(|now| now.contains("\r\n"))?;
        let spelled = |text: Option<&str>| text.map(|text| text.replace('\n', "\r\n"));
        as_given(spelled(old).as_deref(), spelled(new).as_deref())
    })
}

/// Of the server a tool came with.
pub fn server_from(place: Option<&str>) -> ServerFrom {
    match place {
        Some("dynamic") => ServerFrom::TheRun,
        Some(place) if FOR_MORE_THAN_A_RUN.contains(&place) => ServerFrom::Elsewhere,
        _ => ServerFrom::NotKnown,
    }
}

pub fn asks(mode: Option<&str>) -> AgentAsks {
    match mode {
        Some("bypassPermissions") => AgentAsks::Nobody,
        _ => AgentAsks::ThePerson,
    }
}

/// While it plans, it writes the plan as `plans/<name>.md` of its own folder. Whether a file lies in a folder
/// the person opened, where none is a plan, is not seen here.
fn is_a_plan(input: &Map<String, Value>) -> bool {
    let file = input.get("file_path").and_then(Value::as_str);
    let file = file.unwrap_or_default();
    let mut names = file.rsplit('/');
    names.next().is_some_and(|name| name.ends_with(".md"))
        && names.next() == Some("plans")
        && !file.contains("/../")
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn named(tool: &str) -> CallDoes {
        does(tool, &Map::new(), Some("default"))
    }

    #[test]
    fn a_tool_that_nobody_named_is_not_known() {
        assert_eq!(named("Write"), CallDoes::Writes);
        assert_eq!(named("Bash"), CallDoes::Runs);
        assert_eq!(named("Skill"), CallDoes::Runs);
        assert_eq!(named("Read"), CallDoes::Reads);
        for tool in ["NewTool", "write", "mcp__other__send", ""] {
            assert_eq!(named(tool), CallDoes::NotKnown, "{tool}");
        }
    }

    #[test]
    fn the_text_after_an_edit_is_told_or_nobody_can_tell() {
        let after = |tool: &str, input: Value, now: Option<&str>| {
            text_after(tool, input.as_object().expect("an object"), now)
        };
        let edit = |old: &str, new: &str| json!({ "old_string": old, "new_string": new });
        let is = |text: &str| Some(text.to_owned());
        assert_eq!(after("Write", json!({ "content": "a" }), None), is("a"));
        assert_eq!(
            after("Edit", edit("b\nc", "x\ny"), Some("a\nb\nc")),
            is("a\nx\ny")
        );
        let windows = Some("a\r\nb\r\nc");
        assert_eq!(
            after("Edit", edit("b\nc", "x\ny"), windows),
            is("a\r\nx\r\ny")
        );
        assert_eq!(after("Edit", edit("z", "x"), Some("a")), None);
        assert_eq!(after("Edit", edit("a", "x"), None), None);
        let edits = json!({ "edits": [edit("a", "b"), edit("b", "c")] });
        assert_eq!(after("MultiEdit", edits, Some("a")), is("c"));
        let edits = json!({ "edits": [edit("a", "b"), edit("z", "c")] });
        assert_eq!(after("MultiEdit", edits, Some("a")), None);
    }

    #[test]
    fn a_plan_is_one_only_while_it_plans() {
        let write = |file: &str, mode: &str| {
            let input = json!({ "file_path": file });
            does("Write", input.as_object().expect("an object"), Some(mode))
        };
        let plan = "/home/me/.claude/plans/a.md";
        assert_eq!(write(plan, "plan"), CallDoes::WritesItsPlan);
        assert_eq!(write(plan, "bypassPermissions"), CallDoes::Writes);
        assert_eq!(write("/map/organization/a.md", "plan"), CallDoes::Writes);
        assert_eq!(write("/map/x/../plans/b.md", "plan"), CallDoes::Writes);
    }

    #[test]
    fn a_server_is_of_the_run_only_by_the_one_word_for_that() {
        assert_eq!(server_from(Some("dynamic")), ServerFrom::TheRun);
        for place in FOR_MORE_THAN_A_RUN {
            assert_eq!(server_from(Some(place)), ServerFrom::Elsewhere);
        }
        assert_eq!(server_from(Some("session")), ServerFrom::NotKnown);
        assert_eq!(server_from(None), ServerFrom::NotKnown);
    }
}
