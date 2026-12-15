//! An automation file read into what it says, before any rule: the frontmatter's title, blocks and
//! lines as written, and the body's sections. Every line end is LF from here on.

use saphyr::{LoadableYamlNode, MarkedYaml, Scalar, YamlData};
use saphyr_parser::{Event, Parser, Span};
use vault_document::{Document, RawShape};

use crate::refusal::{Refusal, Unreadable};

/// The largest frontmatter read: a real automation's is a few kilobytes.
pub const FRONTMATTER_MAX_BYTES: usize = 128 * 1024;
/// The deepest nesting read: the file is a map holding `blocks`, a list of maps (three levels).
const FRONTMATTER_MAX_DEPTH: usize = 4;

pub(crate) const TITLE_KEY: &str = "title";
pub(crate) const BLOCKS_KEY: &str = "blocks";
pub(crate) const LINES_KEY: &str = "lines";

/// A frontmatter value as the rules ask: text (a scalar as written), or anything else.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum RawValue {
    Text(String),
    /// A list, a map or an empty value.
    NotText,
}

/// One entry of `blocks`: its fields in file order, or `None` when the entry is not a map.
#[derive(Debug, Clone)]
pub(crate) struct RawBlock {
    pub fields: Option<Vec<(String, RawValue)>>,
}

/// One `## ` section of the body: its heading as written and the text under it, trimmed of blank
/// lines at either end.
#[derive(Debug, Clone)]
pub(crate) struct RawSection {
    pub heading: String,
    pub text: String,
    /// A code fence opened in the section and never closed, which would swallow whatever section
    /// a writer put after it.
    pub fence_left_open: bool,
}

#[derive(Debug, Clone, Default)]
pub(crate) struct RawFile {
    pub title: Option<RawValue>,
    pub blocks: Vec<RawBlock>,
    pub lines: Vec<RawValue>,
    /// What the body says before its first section, trimmed.
    pub notes: String,
    pub sections: Vec<RawSection>,
}

/// Reads `bytes` as Markdown with a YAML frontmatter. A refusal here is the only one the file
/// gets: nothing after it can be read.
pub(crate) fn read_file(bytes: Vec<u8>, refusals: &mut Vec<Refusal>) -> Option<RawFile> {
    let unreadable = |reason| Refusal::Unreadable { reason };
    let document = Document::from_bytes(bytes);
    if !document.is_exact() {
        refusals.push(unreadable(Unreadable::NotUtf8));
        return None;
    }
    match document.shape() {
        RawShape::Framed => {}
        RawShape::Unclosed => {
            refusals.push(unreadable(Unreadable::NeverCloses));
            return None;
        }
        RawShape::Empty | RawShape::Plain => {
            refusals.push(unreadable(Unreadable::NoFrontmatter));
            return None;
        }
    }
    let parts = document.parts();
    // The parts are: byte-order mark, opening fence, the lines between, closing fence, body.
    let between = parts
        .get(2..parts.len().saturating_sub(2))
        .unwrap_or_default()
        .concat()
        .replace("\r\n", "\n");
    let mut file = match read_frontmatter(&between) {
        Ok(file) => file,
        Err(reason) => {
            refusals.push(unreadable(reason));
            return None;
        }
    };
    refusals.extend(file.1);
    let (notes, sections) = sections(&document.body());
    file.0.notes = notes;
    file.0.sections = sections;
    Some(file.0)
}

/// Refuses, from the parser's events alone and before any tree is built, a frontmatter that is too
/// large, holds an anchor or an alias, or nests too deep.
fn refuse_unbounded(region: &str) -> Result<(), Unreadable> {
    if region.len() > FRONTMATTER_MAX_BYTES {
        return Err(Unreadable::TooLarge);
    }
    let mut depth = 0usize;
    for event in Parser::new_from_str(region) {
        let (event, _) = event.map_err(|_| Unreadable::NotYaml)?;
        match event {
            Event::Alias(_) => return Err(Unreadable::AnchorOrAlias),
            Event::Scalar(_, _, anchor, _) if anchor != 0 => return Err(Unreadable::AnchorOrAlias),
            Event::SequenceStart(anchor, _) | Event::MappingStart(anchor, _) => {
                if anchor != 0 {
                    return Err(Unreadable::AnchorOrAlias);
                }
                depth += 1;
                if depth > FRONTMATTER_MAX_DEPTH {
                    return Err(Unreadable::TooDeep);
                }
            }
            Event::SequenceEnd | Event::MappingEnd => depth = depth.saturating_sub(1),
            _ => {}
        }
    }
    Ok(())
}

/// The frontmatter's text, found by the parser's spans, which count characters.
struct RegionText<'a> {
    text: &'a str,
    char_starts: Vec<usize>,
}

impl<'a> RegionText<'a> {
    fn new(text: &'a str) -> Self {
        let mut char_starts: Vec<usize> = text.char_indices().map(|(at, _)| at).collect();
        char_starts.push(text.len());
        Self { text, char_starts }
    }

    fn of(&self, span: Span) -> Option<&'a str> {
        let start = *self.char_starts.get(span.start.index())?;
        let end = *self.char_starts.get(span.end.index())?;
        self.text.get(start..end)
    }
}

/// The file's three keys, and a refusal for every other top-level key and for a key that is not
/// a list where one is read.
fn read_frontmatter(region: &str) -> Result<(RawFile, Vec<Refusal>), Unreadable> {
    refuse_unbounded(region)?;
    let source = RegionText::new(region);
    let documents = MarkedYaml::load_from_str(region).map_err(|_| Unreadable::NotYaml)?;
    let mut file = RawFile::default();
    let mut unknown = Vec::new();
    if documents.len() > 1 {
        return Err(Unreadable::SeveralDocuments);
    }
    let Some(root) = documents.first() else {
        return Ok((file, unknown));
    };
    let entries = match &root.data {
        YamlData::Mapping(entries) => entries,
        YamlData::Value(Scalar::Null) => return Ok((file, unknown)),
        _ => return Err(Unreadable::NotAMap),
    };
    for (key, value) in entries {
        let name = match value_of(key, &source) {
            RawValue::Text(name) => name,
            RawValue::NotText => String::new(),
        };
        match name.as_str() {
            TITLE_KEY => file.title = Some(value_of(value, &source)),
            BLOCKS_KEY => match &value.data {
                YamlData::Sequence(items) => {
                    file.blocks = items.iter().map(|item| raw_block(item, &source)).collect();
                }
                YamlData::Value(Scalar::Null) => {}
                _ => unknown.push(Refusal::NotAList {
                    key: BLOCKS_KEY.to_string(),
                }),
            },
            LINES_KEY => match &value.data {
                YamlData::Sequence(items) => {
                    file.lines = items.iter().map(|item| value_of(item, &source)).collect();
                }
                YamlData::Value(Scalar::Null) => {}
                _ => unknown.push(Refusal::NotAList {
                    key: LINES_KEY.to_string(),
                }),
            },
            _ => unknown.push(Refusal::UnknownKey { key: name }),
        }
    }
    Ok((file, unknown))
}

fn raw_block(item: &MarkedYaml<'_>, source: &RegionText<'_>) -> RawBlock {
    let fields = match &item.data {
        YamlData::Mapping(entries) => Some(
            entries
                .iter()
                .map(|(key, value)| {
                    let name = match value_of(key, source) {
                        RawValue::Text(name) => name,
                        RawValue::NotText => String::new(),
                    };
                    (name, value_of(value, source))
                })
                .collect(),
        ),
        _ => None,
    };
    RawBlock { fields }
}

/// A scalar as text. A number or a boolean is its text as written (`007`, `1.10`), which only an
/// unquoted scalar can be, so its span holds exactly that text.
fn value_of(node: &MarkedYaml<'_>, source: &RegionText<'_>) -> RawValue {
    match &node.data {
        YamlData::Value(Scalar::Integer(_) | Scalar::FloatingPoint(_) | Scalar::Boolean(_)) => {
            source
                .of(node.span)
                .map(str::trim)
                .filter(|text| !text.is_empty())
                .map_or(RawValue::NotText, |text| RawValue::Text(text.to_string()))
        }
        YamlData::Value(Scalar::String(text)) => RawValue::Text(text.to_string()),
        YamlData::Representation(text, _, _) => RawValue::Text(text.to_string()),
        YamlData::Tagged(_, inner) => value_of(inner, source),
        _ => RawValue::NotText,
    }
}

/// The fence `line` is made of: its character and how many times it repeats, at least three.
fn fence_of(line: &str) -> Option<(char, usize)> {
    let trimmed = line.trim_start();
    let mark = trimmed
        .chars()
        .next()
        .filter(|mark| matches!(mark, '`' | '~'))?;
    let length = trimmed
        .chars()
        .take_while(|character| *character == mark)
        .count();
    (length >= 3).then_some((mark, length))
}

/// Whether `line` closes the fence `open`: the same character, at least as many, nothing after.
fn closes(line: &str, (mark, length): (char, usize)) -> bool {
    fence_of(line).is_some_and(|(held, count)| {
        held == mark && count >= length && line.trim().chars().all(|character| character == mark)
    })
}

/// The body's text before its first `## ` heading, and each `## ` section after it. A heading
/// inside a fenced code block is part of the text.
pub(crate) fn sections(body: &str) -> (String, Vec<RawSection>) {
    let mut notes: Vec<&str> = Vec::new();
    let mut sections: Vec<(String, Vec<&str>)> = Vec::new();
    let mut fence: Option<(char, usize)> = None;
    for line in body.lines() {
        fence = match fence {
            Some(open) if closes(line, open) => None,
            Some(open) => Some(open),
            None => fence_of(line),
        };
        let in_fence = fence.is_some();
        let heading = (!in_fence).then(|| line.strip_prefix("## ")).flatten();
        match (heading, sections.last_mut()) {
            (Some(heading), _) => sections.push((heading.trim().to_string(), Vec::new())),
            (None, Some((_, lines))) => lines.push(line),
            (None, None) => notes.push(line),
        }
    }
    let count = sections.len();
    let sections = sections
        .into_iter()
        .enumerate()
        .map(|(at, (heading, lines))| RawSection {
            heading,
            text: trimmed_block(&lines),
            fence_left_open: fence.is_some() && at + 1 == count,
        })
        .collect();
    (trimmed_block(&notes), sections)
}

/// Lines joined with LF, trailing spaces dropped from each, blank lines at either end dropped.
fn trimmed_block(lines: &[&str]) -> String {
    let kept: Vec<&str> = lines.iter().map(|line| line.trim_end()).collect();
    let start = kept.iter().position(|line| !line.is_empty());
    let end = kept.iter().rposition(|line| !line.is_empty());
    match (start, end) {
        (Some(start), Some(end)) => kept.get(start..=end).unwrap_or_default().join("\n"),
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_heading_inside_a_code_fence_is_text_of_its_section() {
        let (notes, sections) = sections(
            "Intro.  \n\n## extract\n\nPull out.\n```\n## not a heading\n```\n\n\n## other\nx\n",
        );
        assert_eq!(notes, "Intro.");
        assert_eq!(sections.len(), 2);
        assert_eq!(sections[0].heading, "extract");
        assert_eq!(sections[0].text, "Pull out.\n```\n## not a heading\n```");
        assert_eq!(sections[1].text, "x");
    }

    #[test]
    fn a_hostile_frontmatter_is_refused_before_any_tree_is_built() {
        let mut refusals = Vec::new();
        let alias = "---\ntitle: &a x\nlines: *a\n---\n".as_bytes().to_vec();
        assert!(read_file(alias, &mut refusals).is_none());
        let deep = format!("---\ntitle: {}x{}\n---\n", "[".repeat(10), "]".repeat(10));
        assert!(read_file(deep.into_bytes(), &mut refusals).is_none());
        assert_eq!(
            refusals,
            [
                Refusal::Unreadable {
                    reason: Unreadable::AnchorOrAlias
                },
                Refusal::Unreadable {
                    reason: Unreadable::TooDeep
                },
            ]
        );
    }

    /// Runs `read_file` on a thread with a 2 MiB stack, the size of a spawned thread's default, so
    /// a tree too deep to drop would abort this test rather than pass on a larger main stack.
    fn refusal_on_a_small_stack(text: String) -> Vec<Refusal> {
        std::thread::Builder::new()
            .stack_size(2 * 1024 * 1024)
            .spawn(move || {
                let mut refusals = Vec::new();
                assert!(read_file(text.into_bytes(), &mut refusals).is_none());
                refusals
            })
            .unwrap()
            .join()
            .unwrap()
    }

    /// Nine anchors, each a list of nine aliases of the one before: 9^9 nodes once expanded.
    fn alias_bomb() -> String {
        let mut text = String::from("---\nl0: &l0 [lol, lol, lol, lol, lol, lol, lol, lol, lol]\n");
        for level in 1..9 {
            let aliases = vec![format!("*l{}", level - 1); 9].join(", ");
            text.push_str(&format!("l{level}: &l{level} [{aliases}]\n"));
        }
        text.push_str("---\n");
        text
    }

    /// saphyr 0.4.1 sets no nesting limit and its alias budget can be bypassed; until a release
    /// fixes both, the event pre-check must refuse these before `MarkedYaml` builds anything.
    #[test]
    fn ten_thousand_levels_and_an_alias_bomb_are_refused_before_saphyr_loads_them() {
        let block = format!("---\nblocks:\n{}x\n---\n", "- ".repeat(10_000));
        let flow = format!(
            "---\nblocks: {}x{}\n---\n",
            "{a: ".repeat(10_000),
            "}".repeat(10_000)
        );
        for (text, reason) in [
            (block, Unreadable::TooDeep),
            (flow, Unreadable::TooDeep),
            (alias_bomb(), Unreadable::AnchorOrAlias),
        ] {
            assert!(text.len() < FRONTMATTER_MAX_BYTES);
            let started = std::time::Instant::now();
            assert_eq!(
                refusal_on_a_small_stack(text),
                [Refusal::Unreadable { reason }]
            );
            // The refusal reads a few hundred events; a second is room for a loaded machine.
            assert!(started.elapsed() < std::time::Duration::from_secs(1));
        }
    }
}
