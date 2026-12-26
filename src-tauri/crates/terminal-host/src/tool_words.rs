//! What a tool of Claude Code is given, in the words of a conversation. What no part there names stands
//! among the fields. Only the short heading of a question, and beside a plan the file it is kept in and
//! the commands it foresees, are left out: Claude Code takes none of them for leave.

use agent_talk::{AskedOption, AskedQuestion, Field, Wanted};
use atlas_contract::Millis;
use serde_json::{Map, Value};

use crate::work_folder::WorkFolder;

/// A longer value is told as JSON without rows of its own, which can be a hundred times as long with them.
const LONGEST_IN_ROWS: usize = 64 * 1024;

/// None for a question or a plan in a form this does not know.
pub(crate) fn wanted(tool: &str, input: &Map<String, Value>, place: &WorkFolder) -> Option<Wanted> {
    Some(match tool {
        "AskUserQuestion" => Wanted::Choice {
            questions: questions(input)?,
        },
        "ExitPlanMode" => Wanted::Plan {
            plan: input.get("plan")?.as_str()?.to_owned(),
        },
        _ => leave(tool, input.clone(), place),
    })
}

fn questions(input: &Map<String, Value>) -> Option<Vec<AskedQuestion>> {
    let asked = input.get("questions")?.as_array()?;
    let questions: Vec<AskedQuestion> = asked.iter().map(question).collect::<Option<_>>()?;
    let is_told_apart = questions.iter().enumerate().all(|(at, one)| {
        let mut before = questions.iter().take(at);
        !before.any(|other| other.text == one.text)
    });
    (!questions.is_empty() && is_told_apart).then_some(questions)
}

fn question(asked: &Value) -> Option<AskedQuestion> {
    let text = |of: &Value, name: &str| Some(of.get(name)?.as_str()?.to_owned());
    let options = asked.get("options")?.as_array()?.iter();
    let options = options.map(|option| {
        Some(AskedOption {
            label: text(option, "label")?,
            description: text(option, "description").unwrap_or_default(),
        })
    });
    Some(AskedQuestion {
        text: text(asked, "question")?,
        takes_several: asked.get("multiSelect").and_then(Value::as_bool) == Some(true),
        options: options.collect::<Option<_>>()?,
    })
}

/// A tool whose input has not the form known here is shown field by field, so a new version of Claude
/// Code hides nothing.
fn leave(tool: &str, mut input: Map<String, Value>, place: &WorkFolder) -> Wanted {
    let has = |names: &[&str]| {
        let mut values = names.iter().map(|name| input.get(*name));
        values.all(|value| value.is_some_and(Value::is_string))
    };
    match tool {
        "Bash" if has(&["command"]) => Wanted::Command {
            command: text(&mut input, "command").unwrap_or_default(),
            description: text(&mut input, "description"),
            in_background: flag(&mut input, "run_in_background"),
            limit_ms: number(&mut input, "timeout").map(Millis::of),
            others: fields(input),
        },
        "Edit" if has(&["file_path", "old_string", "new_string"]) => Wanted::Edit {
            file: place.name(&text(&mut input, "file_path").unwrap_or_default()),
            before: text(&mut input, "old_string").unwrap_or_default(),
            after: text(&mut input, "new_string").unwrap_or_default(),
            everywhere: flag(&mut input, "replace_all"),
            others: fields(input),
        },
        "Write" if has(&["file_path", "content"]) => Wanted::Write {
            file: place.name(&text(&mut input, "file_path").unwrap_or_default()),
            text: text(&mut input, "content").unwrap_or_default(),
            others: fields(input),
        },
        _ => {
            if tool == "NotebookEdit"
                && let Some(Value::String(file)) = input.get_mut("notebook_path")
            {
                *file = place.name(file);
            }
            Wanted::Tool {
                name: tool.to_owned(),
                fields: fields(input),
            }
        }
    }
}

/// Each takes a value out only where it has the form asked for: any other stays among the fields.
fn text(input: &mut Map<String, Value>, name: &str) -> Option<String> {
    let text = input.get(name)?.as_str()?.to_owned();
    input.remove(name);
    Some(text)
}

fn flag(input: &mut Map<String, Value>, name: &str) -> bool {
    let flag = input.get(name).and_then(Value::as_bool);
    if flag.is_some() {
        input.remove(name);
    }
    flag.unwrap_or(false)
}

fn number(input: &mut Map<String, Value>, name: &str) -> Option<u64> {
    let number = input.get(name)?.as_u64()?;
    input.remove(name);
    Some(number)
}

pub(crate) fn as_json(value: &Value) -> String {
    let short = value.to_string();
    if short.len() > LONGEST_IN_ROWS {
        return short;
    }
    serde_json::to_string_pretty(value).unwrap_or(short)
}

fn fields(input: Map<String, Value>) -> Vec<Field> {
    let fields = input.into_iter().map(|(name, value)| Field {
        name,
        value: match value {
            Value::String(text) => text,
            value => as_json(&value),
        },
    });
    fields.collect()
}

#[cfg(test)]
mod tests;
