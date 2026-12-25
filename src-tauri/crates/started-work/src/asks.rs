//! What the agents of started tasks ask the person now, taken apart for whoever shows it: the work
//! screen and the menu bar read the same request. What no part here names stands among the fields. Only
//! the short heading of a question, and beside a plan the file it is kept in and the commands it
//! foresees, are left out: Claude Code takes none of them for leave.

use std::path::{Component, Path, PathBuf};

use atlas_contract::{Millis, Moment, wire};
use confined_files::{composed_name, epoch_milliseconds, real_path};
use serde_json::{Map, Value};
use terminal_host::asks::{Answer, Answered, Ask, Asked, AsksChanged, Question};
use uuid::Uuid;

use crate::tasks::StartedWork;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AskId(String);

impl AskId {
    pub fn is(&self, id: Uuid) -> bool {
        self.0 == id.to_string()
    }
}

/// The id the task has in the list of started work.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AskingTask(String);

impl AskingTask {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AskingTerminal(String);

/// One request of a task's agent that waits for the person.
#[wire(output)]
#[derive(Clone, PartialEq)]
pub struct TaskAsk {
    pub id: AskId,
    pub task: AskingTask,
    /// The terminal the same question stands on.
    pub terminal: AskingTerminal,
    pub asked_at: Option<Moment>,
    /// The whole path of the folder the agent works in, where that is not in the task's folder.
    pub elsewhere: Option<String>,
    pub what: Wanted,
}

#[wire(output)]
#[derive(Clone, PartialEq)]
pub enum Wanted {
    Command {
        command: String,
        /// The agent's own words for it.
        description: Option<String>,
        in_background: bool,
        limit_ms: Option<Millis>,
        others: Vec<Field>,
    },
    Edit {
        /// From the task's folder where it is in there, else the whole path.
        file: String,
        before: String,
        after: String,
        everywhere: bool,
        others: Vec<Field>,
    },
    /// The whole file becomes `text`.
    Write {
        /// As that of an edit.
        file: String,
        text: String,
        others: Vec<Field>,
    },
    Tool {
        name: String,
        fields: Vec<Field>,
    },
    /// Markdown.
    Plan {
        plan: String,
    },
    Choice {
        questions: Vec<AskedQuestion>,
    },
}

/// What a tool was given under one name.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct Field {
    pub name: String,
    /// A text as it is, all else as JSON.
    pub value: String,
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct AskedQuestion {
    pub text: String,
    pub takes_several: bool,
    pub options: Vec<AskedOption>,
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct AskedOption {
    pub label: String,
    pub description: String,
}

impl Wanted {
    /// Its kind, which says nothing of what is asked.
    pub const fn word(&self) -> &'static str {
        match self {
            Self::Command { .. } => "command",
            Self::Edit { .. } => "edit",
            Self::Write { .. } => "write",
            Self::Tool { .. } => "tool",
            Self::Plan { .. } => "plan",
            Self::Choice { .. } => "choice",
        }
    }
}

impl StartedWork {
    /// Has `tell` told whenever a request came or went, once for a run of Atlas. Only an agent opened
    /// from then on is asked for its requests.
    pub fn tell_asks(&self, tell: AsksChanged) {
        let _ = self.tells_asks().set(tell);
    }

    /// Every request that waits now.
    pub fn asks(&self) -> Vec<TaskAsk> {
        let asks = self.host().asks().into_iter();
        let asks = asks.filter_map(|(terminal, ask)| {
            let (task, folder) = self.task_of(&terminal)?;
            Some(shown(ask, task, terminal, &folder))
        });
        asks.collect()
    }

    pub fn answer_ask(&self, ask: Uuid, answer: &Answer) -> Answered {
        self.host().answer(ask, answer)
    }
}

fn shown(ask: Ask, task: Uuid, terminal: String, folder: &Path) -> TaskAsk {
    let place = Folder::of(folder);
    TaskAsk {
        id: AskId(ask.id.to_string()),
        task: AskingTask(task.to_string()),
        terminal: AskingTerminal(terminal),
        asked_at: Moment::at_epoch_ms(epoch_milliseconds(ask.asked_at)),
        elsewhere: ask
            .folder
            .filter(|works_in| place.inside(works_in).is_none()),
        what: match ask.what {
            Asked::Leave { tool, input } => leave(tool, input, &place),
            Asked::Plan { plan } => Wanted::Plan { plan },
            Asked::Choice { questions } => Wanted::Choice {
                questions: questions.into_iter().map(question).collect(),
            },
        },
    }
}

fn question(question: Question) -> AskedQuestion {
    let options = question.options.into_iter().map(|option| AskedOption {
        label: option.label,
        description: option.description,
    });
    AskedQuestion {
        text: question.text,
        takes_several: question.takes_several,
        options: options.collect(),
    }
}

/// A tool whose input has not the form known here is shown field by field, so a new version of Claude
/// Code hides nothing.
fn leave(tool: String, mut input: Map<String, Value>, place: &Folder) -> Wanted {
    let has = |names: &[&str]| {
        let mut values = names.iter().map(|name| input.get(*name));
        values.all(|value| value.is_some_and(Value::is_string))
    };
    match tool.as_str() {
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
        _ => Wanted::Tool {
            name: tool,
            fields: fields(input),
        },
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

fn fields(input: Map<String, Value>) -> Vec<Field> {
    let fields = input.into_iter().map(|(name, value)| Field {
        name,
        value: match value {
            Value::String(text) => text,
            value => serde_json::to_string_pretty(&value).unwrap_or_else(|_| value.to_string()),
        },
    });
    fields.collect()
}

/// A task's folder under each name it goes by: as Git has it, and as the disk says it. Names are
/// compared composed, as one Korean name is spelled in two ways.
struct Folder(Vec<PathBuf>);

impl Folder {
    fn of(folder: &Path) -> Self {
        let real = real_path(folder).ok();
        let names = [folder.to_path_buf()].into_iter().chain(real);
        Self(
            names
                .map(|name| composed(&name.to_string_lossy()))
                .collect(),
        )
    }

    /// The path inside the folder; `None` for one that leads out of it, or may.
    fn inside(&self, path: &str) -> Option<PathBuf> {
        let path = composed(path);
        let climbs = path.components().any(|part| part == Component::ParentDir);
        let mut names = self.0.iter();
        let inside = names.find_map(|folder| path.strip_prefix(folder).ok())?;
        (!climbs).then(|| inside.to_path_buf())
    }

    fn name(&self, file: &str) -> String {
        let inside = self
            .inside(file)
            .filter(|name| !name.as_os_str().is_empty());
        inside.map_or_else(
            || file.to_owned(),
            |name| name.to_string_lossy().into_owned(),
        )
    }
}

fn composed(path: &str) -> PathBuf {
    PathBuf::from(composed_name(path).into_owned())
}

#[cfg(test)]
mod tests;
