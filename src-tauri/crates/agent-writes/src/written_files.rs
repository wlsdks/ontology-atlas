use serde_json::Value;

use crate::opened_folders::{parts, trimmed};
use crate::tool_table::Arguments;

const PROJECT_SOURCES: &str = ".ontology-atlas/project-sources.json";
const PROJECT_MEANING: &str = ".ontology-atlas/project-meaning.json";

pub(crate) const fn unnamed(_: &Arguments) -> Option<Vec<String>> {
    None
}

pub(crate) fn of_a_patch(arguments: &Arguments) -> Option<Vec<String>> {
    match arguments.get("patches") {
        None => notes([arguments.get("slug")]),
        Some(patches) => notes(rows(patches).map(|row| row.get("slug"))),
    }
}

pub(crate) fn of_concepts(arguments: &Arguments) -> Option<Vec<String>> {
    notes(rows(arguments.get("concepts")?).map(|row| row.get("slug")))
}

pub(crate) fn of_relations(arguments: &Arguments) -> Option<Vec<String>> {
    notes(rows(arguments.get("relations")?).flat_map(|row| [row.get("from"), row.get("to")]))
}

pub(crate) fn of_a_binding(arguments: &Arguments) -> Option<Vec<String>> {
    project_and(arguments, PROJECT_SOURCES)
}

pub(crate) fn of_a_meaning(arguments: &Arguments) -> Option<Vec<String>> {
    project_and(arguments, PROJECT_MEANING)
}

fn project_and(arguments: &Arguments, record: &str) -> Option<Vec<String>> {
    let mut files = notes([arguments.get("projectSlug")])?;
    files.push(record.to_string());
    Some(files)
}

fn rows(list: &Value) -> impl Iterator<Item = &Value> {
    list.as_array().into_iter().flatten()
}

/// The Markdown file of each slug, once; `None` when one names no file or there is none.
fn notes<'a>(slugs: impl IntoIterator<Item = Option<&'a Value>>) -> Option<Vec<String>> {
    let mut files = Vec::new();
    for slug in slugs {
        let file = note(slug?.as_str()?)?;
        if !files.contains(&file) {
            files.push(file);
        }
    }
    (!files.is_empty()).then_some(files)
}

fn note(slug: &str) -> Option<String> {
    let names: Vec<&str> = parts(trimmed(slug)).collect();
    let is_plain = names.iter().all(|name| !matches!(*name, "" | "." | ".."));
    is_plain.then(|| format!("{}.md", names.join("/")))
}
