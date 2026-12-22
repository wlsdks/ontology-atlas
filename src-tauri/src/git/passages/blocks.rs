//! A document as the places a reader names: its properties, and the headings, paragraphs, list
//! items, table rows and code blocks of its body.

use std::borrow::Cow;

use open_folder::DefinitionPlace;
use serde::Serialize;
use vault_document::Document;
use vault_document::frontmatter::entry_parts;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Part {
    Property,
    Heading,
    Text,
    Code,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) struct Block<'a> {
    pub(super) part: Part,
    /// The property's name, or the nearest heading above; `None` before the first heading, and for
    /// front matter that no property owns.
    pub(super) under: Option<String>,
    /// Text a reader sees as one line is one line: a paragraph's line breaks are single spaces.
    /// Code and properties keep theirs.
    pub(super) text: String,
    /// Prose where the document's definition belongs.
    pub(super) is_definition: bool,
    /// As written, to tell a change of line breaks alone.
    pub(super) written: Cow<'a, str>,
}

/// The front matter's properties as written, in order. A key written twice is two blocks.
pub(super) fn properties(document: &Document) -> Vec<Block<'_>> {
    document
        .written_entries()
        .filter_map(|(key, range)| {
            let written = document.raw().get(range)?;
            let (first, below) = written.split_once('\n').unwrap_or((written, ""));
            let (_, value) = entry_parts(first.trim_end())?;
            let text = format!("{value}\n{}", below.replace("\r\n", "\n"));
            Some(Block {
                part: Part::Property,
                under: Some(key.to_string()),
                text: text.trim().to_string(),
                is_definition: false,
                written: Cow::Borrowed(written),
            })
        })
        .chain(lines_of_no_property(document))
        .collect()
}

/// The front matter that no property owns, as one place without a name: comments, and lines the
/// vault's reader skips. A restore takes them away as it does any other line.
fn lines_of_no_property(document: &Document) -> Option<Block<'_>> {
    let raw = document.raw();
    let front_matter = raw.get(..document.body_range().start)?;
    let mut left = String::new();
    let mut at = 0;
    for (_, range) in document.written_entries() {
        left.push_str(front_matter.get(at..range.start).unwrap_or_default());
        at = range.end;
    }
    left.push_str(front_matter.get(at..).unwrap_or_default());
    let text: Vec<&str> = left
        .trim_start_matches('\u{feff}')
        .lines()
        .map(str::trim_end)
        .filter(|line| !line.is_empty() && *line != "---")
        .collect();
    (!text.is_empty()).then(|| Block {
        part: Part::Property,
        under: None,
        text: text.join("\n"),
        is_definition: false,
        written: Cow::Owned(text.join("\n")),
    })
}

pub(super) fn body_blocks(body: &str) -> Vec<Block<'_>> {
    let mut reader = BodyReader {
        body,
        under: None,
        place: DefinitionPlace::default(),
        open: None,
        found: Vec::new(),
    };
    let mut at = 0;
    for line in body.split_inclusive('\n') {
        reader.read_line(line, at, at + line.len());
        at += line.len();
    }
    reader.close();
    reader.found
}

struct OpenBlock<'a> {
    start: usize,
    end: usize,
    /// The fence that ends it, for a code block.
    fence: Option<&'a str>,
}

struct BodyReader<'a> {
    body: &'a str,
    under: Option<String>,
    place: DefinitionPlace,
    open: Option<OpenBlock<'a>>,
    found: Vec<Block<'a>>,
}

impl<'a> BodyReader<'a> {
    fn read_line(&mut self, line: &'a str, start: usize, end: usize) {
        let trimmed = line.trim();
        if let Some(open) = self.open.as_mut()
            && let Some(fence) = open.fence
        {
            open.end = end;
            let is_closing = trimmed.starts_with(fence)
                && trimmed.trim_start_matches(fence_mark(fence)).is_empty();
            if is_closing {
                self.close();
            }
            return;
        }
        let fence = opening_fence(trimmed);
        let heading = heading_text(trimmed);
        let alone = heading.is_some() || trimmed.starts_with('|');
        if trimmed.is_empty() || alone || fence.is_some() || is_list_item(trimmed) {
            self.close();
        }
        if trimmed.is_empty() {
            return;
        }
        if let Some(heading) = heading {
            self.push(Part::Heading, trimmed.to_string(), start..end);
            self.under = Some(heading.to_string());
            self.place.read_heading(trimmed);
            return;
        }
        match self.open.as_mut() {
            Some(open) => open.end = end,
            None => self.open = Some(OpenBlock { start, end, fence }),
        }
        if alone {
            self.close();
        }
    }

    fn close(&mut self) {
        let Some(open) = self.open.take() else {
            return;
        };
        let written = self.body.get(open.start..open.end).unwrap_or_default();
        let (part, text) = if open.fence.is_some() {
            (Part::Code, written.trim_end().to_string())
        } else {
            (
                Part::Text,
                written.split_whitespace().collect::<Vec<_>>().join(" "),
            )
        };
        self.push(part, text, open.start..open.end);
    }

    fn push(&mut self, part: Part, text: String, written: std::ops::Range<usize>) {
        self.found.push(Block {
            part,
            under: self.under.clone(),
            text,
            is_definition: part == Part::Text && self.place.is_here(),
            written: Cow::Borrowed(self.body.get(written).unwrap_or_default()),
        });
    }
}

fn fence_mark(fence: &str) -> char {
    if fence.starts_with('~') { '~' } else { '`' }
}

fn opening_fence(trimmed: &str) -> Option<&str> {
    let mark = trimmed
        .chars()
        .next()
        .filter(|mark| matches!(mark, '`' | '~'))?;
    let length = trimmed.len() - trimmed.trim_start_matches(mark).len();
    let info = trimmed.get(length..)?;
    // Backticks after the fence make the line inline code.
    let opens = length >= 3 && !(mark == '`' && info.contains('`'));
    opens.then(|| trimmed.get(..length)).flatten()
}

fn heading_text(trimmed: &str) -> Option<&str> {
    let text = trimmed.trim_start_matches('#');
    let level = trimmed.len() - text.len();
    ((1..=6).contains(&level) && text.starts_with([' ', '\t']))
        .then(|| text.trim().trim_end_matches('#').trim_end())
}

fn is_list_item(trimmed: &str) -> bool {
    let after_mark = trimmed.strip_prefix(['-', '*', '+']).or_else(|| {
        let digits = trimmed.trim_start_matches(|digit: char| digit.is_ascii_digit());
        (digits.len() < trimmed.len())
            .then(|| digits.strip_prefix(['.', ')']))
            .flatten()
    });
    after_mark.is_some_and(|rest| rest.starts_with([' ', '\t']))
}
