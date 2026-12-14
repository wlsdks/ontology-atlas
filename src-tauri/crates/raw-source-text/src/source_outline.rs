//! What a source is made of, without its contents: its headings, and its sheets with their rows.

use std::collections::HashMap;

use answer_format::whitespace::{is_line_terminator, is_whitespace, trim};
use serde::Serialize;

use crate::citable_unit::{Unit, UnitKind, UnitPlace};
use crate::source_format::SourceFormat;
use crate::units_error::UnitsError;
use crate::whole_source::read_whole_source;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OutlineHeading {
    /// The address a citation writes: a DOCX heading's own, a Markdown heading's line.
    pub anchor: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OutlineSheet {
    pub sheet: String,
    pub rows: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceOutline {
    pub format: SourceFormat,
    pub unit_count: usize,
    pub headings: Vec<OutlineHeading>,
    /// The sheets that hold a row with text, in the workbook's order.
    pub sheets: Vec<OutlineSheet>,
    /// No text was read, so the counts say nothing about the file.
    pub unreadable: bool,
    /// Reading stopped partway, so the outline is of the part before it.
    pub stopped: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// The outline of `bytes`, the file named `<something>.<extension>`.
pub fn read_source_outline(bytes: &[u8], extension: &str) -> Result<SourceOutline, UnitsError> {
    let source = read_whole_source(bytes, extension)?;
    let is_markdown = source.format == SourceFormat::Text
        && ["md", "markdown"]
            .iter()
            .any(|name| extension.eq_ignore_ascii_case(name));
    let headings = if is_markdown {
        markdown_headings(&String::from_utf8_lossy(bytes))
    } else {
        source
            .units
            .iter()
            .filter(|unit| unit.kind == UnitKind::Heading)
            .map(|unit| OutlineHeading {
                anchor: unit.anchor.clone(),
                title: unit.text.clone(),
            })
            .collect()
    };
    Ok(SourceOutline {
        format: source.format,
        unit_count: source.units.len(),
        headings,
        sheets: sheets_of(&source.units),
        unreadable: source.units.is_empty(),
        stopped: source.stopped,
        note: source.note,
    })
}

fn sheets_of(units: &[Unit]) -> Vec<OutlineSheet> {
    let mut sheets: Vec<OutlineSheet> = Vec::new();
    let mut place_of: HashMap<&str, usize> = HashMap::new();
    for unit in units {
        let UnitPlace::Sheet(name) = &unit.place else {
            continue;
        };
        if name.is_empty() {
            continue;
        }
        let place = *place_of.entry(name).or_insert(sheets.len());
        match sheets.get_mut(place) {
            Some(sheet) => sheet.rows += 1,
            None => sheets.push(OutlineSheet {
                sheet: name.clone(),
                rows: 1,
            }),
        }
    }
    sheets
}

/// `line` without its indent, when that is at most the three spaces a Markdown block may have.
fn block_start(line: &str) -> Option<&str> {
    let rest = line.trim_start_matches(' ');
    (line.len() - rest.len() <= 3).then_some(rest)
}

fn trim_blanks(text: &str) -> &str {
    text.trim_end_matches([' ', '\t'])
}

/// A run of at least three backticks or tildes that opens a block line: the mark, the length of the
/// run and what follows it.
fn fence(line: &str) -> Option<(char, usize, &str)> {
    let start = block_start(line).filter(|_| !line.contains(is_line_terminator))?;
    let mark = start
        .chars()
        .next()
        .filter(|mark| matches!(mark, '`' | '~'))?;
    let info = start.trim_start_matches(mark);
    let length = start.len() - info.len();
    (length >= 3).then_some((mark, length, info))
}

/// The title of a `#` heading, empty when it has none; `None` for any other line.
fn hash_title(line: &str) -> Option<&str> {
    let start = block_start(line)?;
    let after = start.trim_start_matches('#');
    if !(1..=6).contains(&(start.len() - after.len())) {
        return None;
    }
    if after.is_empty() {
        return Some("");
    }
    let title = after.trim_start_matches([' ', '\t']);
    if title.len() == after.len() {
        return None;
    }
    let title = title.split(is_line_terminator).next().unwrap_or_default();
    // Closing hashes count only after a blank: `# C#` is titled `C#`.
    let before_hashes = trim_blanks(title).trim_end_matches('#');
    let without_close = trim_blanks(before_hashes);
    let closed =
        before_hashes.len() < trim_blanks(title).len() && without_close.len() < before_hashes.len();
    Some(trim(if closed { without_close } else { title }))
}

/// A line of only `=` or only `-`, which makes the line above it a heading.
fn is_underline(line: &str) -> bool {
    block_start(line).map(trim_blanks).is_some_and(|marks| {
        !marks.is_empty()
            && ['=', '-']
                .iter()
                .any(|mark| marks.trim_matches(*mark).is_empty())
    })
}

/// Whether a line is a paragraph's, which an underline may title: not code, a heading, a quote, a
/// list item or a fence.
fn may_be_underlined(line: &str) -> bool {
    if line.starts_with("    ") || line.starts_with('\t') {
        return false;
    }
    let text = line.trim_start_matches(is_whitespace);
    let mut characters = text.chars();
    match characters.next() {
        Some('#' | '>' | '`' | '~') => false,
        Some('-' | '*' | '+') => !characters.next().is_some_and(is_whitespace),
        _ => true,
    }
}

/// The headings of a Markdown text in order, frontmatter and fenced code left out, each at the line
/// its title is on.
fn markdown_headings(text: &str) -> Vec<OutlineHeading> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut headings = Vec::new();
    let mut in_frontmatter = false;
    let mut open_fence: Option<(char, usize)> = None;
    // The line before this one and its number, while it may still be given an underline.
    let mut above: Option<(usize, &str)> = None;
    for (index, line) in text.split('\n').enumerate() {
        let number = index + 1;
        let line = line.strip_suffix('\r').unwrap_or(line);
        let titled = above
            .take()
            .filter(|(above, line)| above + 1 == number && may_be_underlined(line));
        if trim(line).is_empty() {
            continue;
        }
        above = Some((number, line));
        if number == 1 && trim(line) == "---" {
            in_frontmatter = true;
            continue;
        }
        if in_frontmatter {
            in_frontmatter = !matches!(line.trim_end_matches(is_whitespace), "---" | "...");
            continue;
        }
        let marks = fence(line);
        if let Some((mark, length)) = open_fence {
            if marks.is_some_and(|(found, run, info)| {
                found == mark && run >= length && trim(info).is_empty()
            }) {
                open_fence = None;
            }
            continue;
        }
        if let Some((mark, length, _)) = marks {
            open_fence = Some((mark, length));
            continue;
        }
        if let Some(title) = hash_title(line) {
            if !title.is_empty() {
                headings.push(OutlineHeading {
                    anchor: format!("l{number}"),
                    title: title.to_string(),
                });
            }
            continue;
        }
        if let Some((above, title)) = titled.filter(|_| is_underline(line)) {
            headings.push(OutlineHeading {
                anchor: format!("l{above}"),
                title: trim(title).to_string(),
            });
        }
    }
    headings
}
