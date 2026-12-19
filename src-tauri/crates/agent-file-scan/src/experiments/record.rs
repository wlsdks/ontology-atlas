//! One file of `docs/experiments` read as an `experiment-record/v1` record
//! (`docs/contracts/experiment-records.md`): whether it declares itself, and its fields if it does.

use std::collections::{BTreeSet, HashSet};

use answer_format::whitespace::trim;
use vault_document::frontmatter::{
    Scalar, Value, entry_parts, indentation, javascript_number, unquote,
};
use vault_document::{Document, RawShape};

/// The declaration a record's info block holds.
const DECLARED_TYPE: &str = "experiment";
/// The one format version this reader knows.
const KNOWN_SCHEMA: f64 = 1.0;
const FOLLOW_UP_PREFIX: &str = "Follow-up (";

/// What one file is, once read.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Outcome {
    /// No `doc_type: experiment` line in its info block: nothing of it is sent, not even its name.
    Undeclared,
    /// Declared, but not read as a record.
    NotRead {
        reason: super::NotReadReason,
        value: Option<String>,
    },
    Record(Box<Parsed>),
}

/// A record's fields, and what its body names.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Parsed {
    pub title: String,
    pub date: String,
    pub verdict: super::Verdict,
    pub subjects: Vec<String>,
    pub metrics: Vec<super::Metric>,
    pub links: Vec<String>,
    pub follow_ups: Vec<super::FollowUp>,
    /// Every `*.md` name its body writes, outside its own Follow-up lines and code blocks.
    pub named_files: BTreeSet<String>,
}

fn is_fence(text: &str) -> bool {
    text.strip_prefix("---").is_some_and(|rest| {
        rest.chars()
            .all(|character| character == ' ' || character == '\t')
    })
}

fn lines_of(text: &str) -> impl Iterator<Item = &str> {
    text.strip_prefix('\u{feff}')
        .unwrap_or(text)
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
}

/// The lines between the top `---` lines, and whether a second one closes them; `None` when the
/// file does not open with one.
fn info_block(text: &str) -> Option<(Vec<&str>, bool)> {
    let mut lines = lines_of(text);
    if !lines.next().is_some_and(is_fence) {
        return None;
    }
    let mut block = Vec::new();
    for line in lines {
        if is_fence(line) {
            return Some((block, true));
        }
        block.push(line);
    }
    Some((block, false))
}

/// A top-level `doc_type: experiment` line, read even when the rest of the block does not parse.
fn declares_a_record(block: &[&str]) -> bool {
    block.iter().any(|line| {
        indentation(line) == 0
            && entry_parts(line)
                .is_some_and(|(key, value)| key == "doc_type" && unquote(value) == DECLARED_TYPE)
    })
}

/// Whether the first bytes of a file too large to read declare it.
pub(super) fn head_declares_a_record(head: &str) -> bool {
    info_block(head).is_some_and(|(block, _)| declares_a_record(&block))
}

/// `YYYY-MM-DD`, with a month and a day that can exist.
pub(super) fn is_date(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.len() != 10 || bytes.get(4) != Some(&b'-') || bytes.get(7) != Some(&b'-') {
        return false;
    }
    let digits = |range: std::ops::Range<usize>| {
        text.get(range)
            .filter(|part| part.bytes().all(|byte| byte.is_ascii_digit()))
            .and_then(|part| part.parse::<u32>().ok())
    };
    matches!(
        (digits(0..4), digits(5..7), digits(8..10)),
        (Some(_), Some(1..=12), Some(1..=31))
    )
}

fn date_of(document: &Document, file: &str) -> Option<String> {
    let written = document
        .frontmatter()
        .get("date")
        .map(Value::display_text)
        .map(|text| trim(&text).to_string());
    written.filter(|date| is_date(date)).or_else(|| {
        file.get(..10)
            .filter(|prefix| is_date(prefix) && file.as_bytes().get(10) == Some(&b'-'))
            .map(str::to_string)
    })
}

fn texts_of(value: Option<&Value>) -> Vec<String> {
    let items: Vec<String> = match value {
        Some(Value::List(items)) => items.clone(),
        Some(Value::Text(text)) => vec![text.clone()],
        _ => Vec::new(),
    };
    keep_distinct(items)
}

/// Trimmed, non-empty and first-seen-only, in order. The set beside the list keeps a long list
/// linear: a record may write tens of thousands of items.
pub(super) fn keep_distinct(items: Vec<String>) -> Vec<String> {
    let mut seen: HashSet<String> = HashSet::with_capacity(items.len());
    let mut kept: Vec<String> = Vec::with_capacity(items.len());
    for item in items {
        let item = trim(&item).to_string();
        if !item.is_empty() && seen.insert(item.clone()) {
            kept.push(item);
        }
    }
    kept
}

fn verdict_of(value: Option<&Value>) -> super::Verdict {
    use super::Verdict;
    match value {
        None => Verdict::None,
        Some(Value::Text(text)) => match trim(text) {
            "adopted" => Verdict::Adopted,
            "rejected" => Verdict::Rejected,
            "inconclusive" => Verdict::Inconclusive,
            "fixed" => Verdict::Fixed,
            "" => Verdict::None,
            other => Verdict::Unknown {
                value: other.to_string(),
            },
        },
        Some(other) => Verdict::Unknown {
            value: other.display_text(),
        },
    }
}

/// Each metric's value as its line writes it, so `12.0` stays `12.0`; a metric written inline or
/// under a nested value has none.
fn written_metric_values(document: &Document) -> Vec<(String, Option<String>)> {
    let Some(range) = document.entry_range("metrics") else {
        return Vec::new();
    };
    let block = document.raw().get(range).unwrap_or_default();
    let lines: Vec<&str> = lines_of(block).skip(1).collect();
    let Some(depth) = lines
        .iter()
        .find(|line| !trim(line).is_empty() && !trim(line).starts_with('#'))
        .map(|line| indentation(line))
    else {
        return Vec::new();
    };
    let mut written: Vec<(String, Option<String>)> = Vec::new();
    for line in &lines {
        if trim(line).is_empty() || trim(line).starts_with('#') {
            continue;
        }
        if indentation(line) > depth {
            // A line under a metric makes that metric a list or a map.
            if let Some(last) = written.last_mut() {
                last.1 = None;
            }
            continue;
        }
        if let Some((key, value)) = entry_parts(line) {
            let value = (!value.is_empty()).then(|| value.to_string());
            written.push((key, value));
        }
    }
    written
}

fn metrics_of(document: &Document) -> Vec<super::Metric> {
    let map = document
        .frontmatter()
        .get("metrics")
        .and_then(Value::as_map);
    let written = written_metric_values(document);
    if written.is_empty() {
        // An inline map, `metrics: {runs: 3}`, has no lines of its own to quote.
        return map
            .map(|members| {
                members
                    .iter()
                    .map(|(name, scalar)| super::Metric {
                        name: name.clone(),
                        written: match scalar {
                            Scalar::Number(number) => answer_format::number::text(*number),
                            Scalar::Text(text) => text.clone(),
                            Scalar::Bool(flag) => flag.to_string(),
                        },
                        number: matches!(scalar, Scalar::Number(_)),
                    })
                    .collect()
            })
            .unwrap_or_default();
    }
    written
        .into_iter()
        .map(|(name, value)| {
            let number = value.is_some()
                && match map.and_then(|members| members.get(&name)) {
                    Some(scalar) => matches!(scalar, Scalar::Number(_)),
                    None => value.as_deref().and_then(javascript_number).is_some(),
                };
            super::Metric {
                name,
                written: value.unwrap_or_default(),
                number,
            }
        })
        .collect()
}

/// `Follow-up (YYYY-MM-DD): <text> [<label>](<record file name>)`, quoted whole.
pub(super) fn follow_up_of(line: &str) -> Option<super::FollowUp> {
    let quoted = trim(line);
    let rest = quoted.strip_prefix(FOLLOW_UP_PREFIX)?;
    let date = rest.get(..10).filter(|date| is_date(date))?;
    rest.get(10..)?.strip_prefix("):")?;
    let target = quoted.rfind("](").and_then(|at| {
        let after = quoted.get(at + 2..)?;
        let name = after.get(..after.find(')')?)?;
        file_name_of(name)
    });
    Some(super::FollowUp {
        date: date.to_string(),
        line: quoted.to_string(),
        target,
    })
}

/// The last part of a link or path, without an anchor or query, when it names a Markdown file.
pub(super) fn file_name_of(reference: &str) -> Option<String> {
    let reference = trim(reference);
    let path = reference.split(['#', '?']).next().unwrap_or_default();
    let name = path.rsplit('/').next().unwrap_or_default();
    (name.len() > 3 && name.ends_with(".md")).then(|| name.to_string())
}

/// Characters that end a file name in running text or a Markdown link.
fn ends_a_name(character: char) -> bool {
    character.is_whitespace()
        || matches!(
            character,
            '(' | ')'
                | '['
                | ']'
                | '<'
                | '>'
                | '"'
                | '\''
                | '`'
                | '|'
                | ','
                | ';'
                | '*'
                | '{'
                | '}'
        )
}

/// Every `*.md` name a body line writes. O(the line).
fn named_files_in(line: &str, into: &mut BTreeSet<String>) {
    for word in line.split(ends_a_name) {
        if let Some(name) = file_name_of(word.trim_end_matches(['.', ':', '!', '?'])) {
            into.insert(name);
        }
    }
}

/// The body's first `# ` heading, outside code blocks.
fn heading_of(body: &str) -> Option<String> {
    let mut fenced = false;
    for line in lines_of(body) {
        if trim(line).starts_with("```") {
            fenced = !fenced;
            continue;
        }
        if !fenced && let Some(heading) = line.strip_prefix("# ") {
            let heading = trim(heading);
            if !heading.is_empty() {
                return Some(heading.to_string());
            }
        }
    }
    None
}

/// The body's Follow-up lines, and the Markdown names the rest of it writes.
fn read_body(body: &str) -> (Vec<super::FollowUp>, BTreeSet<String>) {
    let mut follow_ups = Vec::new();
    let mut named = BTreeSet::new();
    let mut fenced = false;
    for line in lines_of(body) {
        if trim(line).starts_with("```") {
            fenced = !fenced;
            continue;
        }
        if fenced {
            continue;
        }
        if let Some(follow_up) = follow_up_of(line) {
            follow_ups.push(follow_up);
        } else {
            named_files_in(line, &mut named);
        }
    }
    (follow_ups, named)
}

/// Whether the reader could not honour a line other than one under `metrics`: a metric whose
/// value is a list or a map is the reader's fault on that line, and the record still shows with
/// that row marked.
fn faults_outside_metrics(document: &Document) -> bool {
    let line_of = |offset: usize| {
        1 + document
            .raw()
            .get(..offset)
            .map_or(0, |before| before.matches('\n').count())
    };
    let metrics = document
        .entry_range("metrics")
        .map(|range| line_of(range.start)..line_of(range.end));
    document.diagnostics().iter().any(|fault| {
        !metrics
            .as_ref()
            .is_some_and(|lines| lines.contains(&fault.line))
    })
}

fn schema_refusal(document: &Document) -> Option<String> {
    let value = document.frontmatter().get("experiment_schema")?;
    let known = match value {
        Value::Number(number) => *number == KNOWN_SCHEMA,
        Value::Text(text) => trim(text) == "1",
        _ => false,
    };
    (!known).then(|| value.display_text())
}

/// Reads `text`, the file named `file` in `docs/experiments`. O(the text).
pub(super) fn read_record(file: &str, text: &str) -> Outcome {
    let Some((block, closed)) = info_block(text) else {
        return Outcome::Undeclared;
    };
    if !declares_a_record(&block) {
        return Outcome::Undeclared;
    }
    let unparsed = Outcome::NotRead {
        reason: super::NotReadReason::Unparsed,
        value: None,
    };
    if !closed {
        return unparsed;
    }
    let document = Document::from_text(text);
    if document.shape() != RawShape::Framed || faults_outside_metrics(&document) {
        return unparsed;
    }
    if let Some(value) = schema_refusal(&document) {
        return Outcome::NotRead {
            reason: super::NotReadReason::NewerFormat,
            value: Some(value),
        };
    }
    let Some(date) = date_of(&document, file) else {
        return Outcome::NotRead {
            reason: super::NotReadReason::NoDate,
            value: None,
        };
    };
    let frontmatter = document.frontmatter();
    let body = document.body();
    let title = frontmatter
        .get("title")
        .and_then(Value::as_text)
        .map(|title| trim(title).to_string())
        .filter(|title| !title.is_empty())
        .or_else(|| heading_of(&body))
        .unwrap_or_else(|| file.to_string());
    let (follow_ups, named_files) = read_body(&body);
    Outcome::Record(Box::new(Parsed {
        title,
        date,
        verdict: verdict_of(frontmatter.get("verdict")),
        subjects: texts_of(frontmatter.get("subjects")),
        metrics: metrics_of(&document),
        links: texts_of(frontmatter.get("links")),
        follow_ups,
        named_files,
    }))
}
