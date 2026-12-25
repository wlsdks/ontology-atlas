//! The projects of a folder: each note under `projects/` or of kind `project`, as its frontmatter
//! states it.

use std::sync::Arc;

use answer_format::whitespace::trim;
use indexmap::IndexMap;
use vault_document::frontmatter::{Frontmatter, Scalar, Value, javascript_number};

use vault_document::tail_of;

use crate::dates::moment;
use crate::graph::locale_names;
use crate::note::excerpt;
use crate::rows::{DocumentRow, MapPosition, ProjectRow, ProjectTimeline};

const PROJECTS_FOLDER: &str = "projects/";

pub(crate) fn is_project(note: &DocumentRow) -> bool {
    note.frontmatter.text("kind") == Some("project") || note.slug.starts_with(PROJECTS_FOLDER)
}

/// One row per project note, in the order of the notes; O(notes).
pub(crate) fn projects(notes: &[Arc<DocumentRow>]) -> Vec<Arc<ProjectRow>> {
    notes
        .iter()
        .filter(|note| is_project(note))
        .filter_map(|note| project_row(note))
        .map(Arc::new)
        .collect()
}

#[allow(
    clippy::cast_precision_loss,
    reason = "a file's time in milliseconds is far below 2^53"
)]
fn project_row(note: &DocumentRow) -> Option<ProjectRow> {
    let frontmatter = &note.frontmatter;
    let file_name = note
        .slug
        .strip_prefix(PROJECTS_FOLDER)
        .unwrap_or_else(|| tail_of(&note.slug));
    let slug = stated(frontmatter, "slug").unwrap_or(file_name);
    if slug.is_empty() {
        return None;
    }
    let name = written(frontmatter, "name")
        .or_else(|| written(frontmatter, "title"))
        .unwrap_or(if note.title.is_empty() {
            file_name
        } else {
            &note.title
        });
    let description: Arc<str> = match stated(frontmatter, "description") {
        Some(description) => description.into(),
        None => excerpt(note.definition_preview.as_deref().unwrap_or_default()).into(),
    };
    let display_names: IndexMap<String, Arc<str>> = locale_names(frontmatter)
        .map(|(locale, name)| (locale.to_string(), name.into()))
        .collect();
    let date = |key| frontmatter.get(key).and_then(moment);
    let updated_at = date("updatedAt").unwrap_or(note.mtime as f64);
    let timeline = ProjectTimeline {
        started_at: date("startedAt"),
        launched_at: date("launchedAt"),
    };
    let text = |key| frontmatter.text(key).map(Arc::from);
    Some(ProjectRow {
        source: note.slug.clone(),
        slug: slug.into(),
        name: name.into(),
        display_names: (!display_names.is_empty()).then_some(display_names),
        category: stated(frontmatter, "category").map(Arc::from),
        status: stated(frontmatter, "status").map(Arc::from),
        description,
        detail: text("detail"),
        tags: texts(frontmatter.get("tags")),
        stack: texts(frontmatter.get("stack")),
        dependencies: texts(frontmatter.get("dependencies")),
        owner: text("owner"),
        icon: text("icon"),
        timeline: (timeline.started_at.is_some() || timeline.launched_at.is_some())
            .then_some(timeline),
        is_hub: frontmatter
            .get("isHub")
            .is_some_and(|hub| hub.display_text().eq_ignore_ascii_case("true"))
            .then_some(true),
        position: position(frontmatter),
        created_at: date("createdAt").unwrap_or(updated_at),
        updated_at,
    })
}

/// The text of `key` as written, when it is not blank. A number is no name.
fn written<'a>(frontmatter: &'a Frontmatter, key: &str) -> Option<&'a str> {
    frontmatter.text(key).filter(|text| !trim(text).is_empty())
}

fn stated<'a>(frontmatter: &'a Frontmatter, key: &str) -> Option<&'a str> {
    written(frontmatter, key).map(trim)
}

/// A list, or a line with commas between its items.
fn texts(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::List(items)) => items
            .iter()
            .filter(|item| !item.is_empty())
            .cloned()
            .collect(),
        Some(Value::Text(line)) => line
            .split(',')
            .map(trim)
            .filter(|item| !item.is_empty())
            .map(str::to_string)
            .collect(),
        _ => Vec::new(),
    }
}

/// `positionX` and `positionY`, else the `x` and `y` of `position`; only finite numbers.
fn position(frontmatter: &Frontmatter) -> Option<MapPosition> {
    let split = |key| frontmatter.get(key).and_then(number);
    let finite = |x: Option<f64>, y: Option<f64>| {
        let (x, y) = (x?, y?);
        (x.is_finite() && y.is_finite()).then_some(MapPosition { x, y })
    };
    finite(split("positionX"), split("positionY")).or_else(|| {
        let inline = frontmatter.get("position")?.as_map()?;
        let member = |key| match inline.get(key)? {
            Scalar::Number(number) => Some(*number),
            Scalar::Bool(flag) => Some(f64::from(u8::from(*flag))),
            Scalar::Text(text) => javascript_number(text),
        };
        finite(member("x"), member("y"))
    })
}

/// `Number(value)`.
fn number(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) => Some(*number),
        Value::Bool(flag) => Some(f64::from(u8::from(*flag))),
        Value::Text(text) => javascript_number(text),
        Value::List(items) => javascript_number(&items.join(",")),
        Value::Map(_) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_of_names_splits_at_its_commas() {
        assert_eq!(
            texts(Some(&Value::Text(" Rust ,, TS,\u{3000}Go".into()))),
            ["Rust", "TS", "Go"]
        );
        assert_eq!(texts(Some(&Value::Number(1.0))), [""; 0]);
    }
}
