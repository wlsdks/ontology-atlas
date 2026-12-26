//! What a tool of Claude Code is given, in the words of a conversation. What no part there names stands
//! among the fields. Only the short heading of a question, and beside a plan the file it is kept in and
//! the commands it foresees, are left out: Claude Code takes none of them for leave.

use std::path::{Component, Path, PathBuf};

use agent_talk::{AskedOption, AskedQuestion, Field, Wanted};
use atlas_contract::Millis;
use confined_files::{composed_name, real_path, resolve_path};
use serde_json::{Map, Value};

/// As many links as a path may lead through before it counts as one that leads nowhere.
const MOST_LINKS: usize = 40;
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
        _ => Wanted::Tool {
            name: tool.to_owned(),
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

/// The folder of an agent's work under each name it goes by: as Git has it, and as the disk says it. Names are
/// compared composed, as one Korean name is spelled in two ways.
pub struct WorkFolder {
    folder: PathBuf,
    names: [PathBuf; 2],
}

/// Where a path that is written as one inside the folder leads.
enum Leads {
    Inside(PathBuf),
    Out(PathBuf),
    /// A link that leads to itself, or a place that cannot be read.
    Nowhere,
}

impl WorkFolder {
    pub fn of(folder: &Path) -> Self {
        let real = where_it_leads(folder).unwrap_or_else(|| folder.to_path_buf());
        let names = [folder, &real].map(|name| composed(&name.to_string_lossy()));
        let folder = folder.to_path_buf();
        Self { folder, names }
    }

    fn below(&self, path: &Path) -> Option<PathBuf> {
        let mut names = self.names.iter();
        let below = names.find_map(|folder| path.strip_prefix(folder).ok())?;
        Some(below.to_path_buf())
    }

    /// `None` for a path that is written as one outside the folder, or climbs. Nothing of such a path is
    /// looked up on the disk; of any other, only where its links lead.
    fn leads(&self, path: &str) -> Option<Leads> {
        let written = composed(path);
        if written
            .components()
            .any(|part| part == Component::ParentDir)
        {
            return None;
        }
        let below = if written.is_relative() {
            written
        } else {
            self.below(&written)?
        };
        // The name as it was given: a disk may know only one of its spellings.
        let real = where_it_leads(&self.folder.join(path));
        Some(match real {
            None => Leads::Nowhere,
            Some(real) if self.below(&composed(&real.to_string_lossy())).is_none() => {
                Leads::Out(real)
            }
            Some(_) => Leads::Inside(below),
        })
    }

    pub fn holds(&self, path: &str) -> bool {
        Path::new(path).is_absolute() && matches!(self.leads(path), Some(Leads::Inside(_)))
    }

    /// From the folder, or the whole path to where it leads outside.
    pub(crate) fn name(&self, file: &str) -> String {
        match self.leads(file) {
            Some(Leads::Inside(name)) if !name.as_os_str().is_empty() => {
                name.to_string_lossy().into_owned()
            }
            Some(Leads::Out(real)) => real.to_string_lossy().into_owned(),
            _ => file.to_owned(),
        }
    }
}

/// Through every link, of which the last may lead to what is not there yet: a write would make it there.
fn where_it_leads(path: &Path) -> Option<PathBuf> {
    let mut path = path.to_path_buf();
    for _ in 0..MOST_LINKS {
        let mut missing = Vec::new();
        let mut there = path.as_path();
        let real = loop {
            if let Ok(real) = real_path(there) {
                break real;
            }
            if there.is_symlink() {
                let link = std::fs::read_link(there).ok()?;
                let parent = real_path(there.parent()?).ok()?;
                break parent.join(link);
            }
            missing.push(there.file_name()?.to_owned());
            there = there.parent()?;
        };
        let is_a_link = there.is_symlink() && real_path(there).is_err();
        let whole = missing
            .iter()
            .rev()
            .fold(real, |path, name| path.join(name));
        if !is_a_link {
            return Some(whole);
        }
        path = resolve_path(Path::new("/"), &whole);
    }
    None
}

fn composed(path: &str) -> PathBuf {
    PathBuf::from(composed_name(path).into_owned())
}

#[cfg(test)]
mod tests;
