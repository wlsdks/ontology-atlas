//! A document as the places a reader names: its properties, and the headings, paragraphs, list
//! items, table rows and code blocks of its body.

use vault_document::Document;
use vault_document::frontmatter::entry_parts;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(super) enum Part {
    Property,
    Heading,
    Text,
    Code,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) struct Block {
    pub(super) part: Part,
    /// The property's; `None` in the body, and for front matter that no property owns.
    pub(super) name: Option<String>,
    /// Text a reader sees as one line is one line: a paragraph's line breaks are single spaces.
    /// Code and properties keep theirs.
    pub(super) text: String,
}

/// The front matter's properties as written, in order. A key written twice is two blocks.
pub(super) fn properties(document: &Document) -> Vec<Block> {
    document
        .written_entries()
        .filter_map(|(key, range)| {
            let written = document.raw().get(range)?;
            let (first, below) = written.split_once('\n').unwrap_or((written, ""));
            let (_, value) = entry_parts(first.trim_end())?;
            let text = format!("{value}\n{}", below.replace("\r\n", "\n"));
            Some(Block {
                part: Part::Property,
                name: Some(key.to_string()),
                text: text.trim().to_string(),
            })
        })
        .chain(lines_of_no_property(document))
        .collect()
}

/// The front matter that no property owns, as one place without a name: comments, and lines the
/// vault's reader skips. A restore takes them away as it does any other line.
fn lines_of_no_property(document: &Document) -> Option<Block> {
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
        name: None,
        text: text.join("\n"),
    })
}

pub(super) fn body_blocks(body: &str) -> Vec<Block> {
    let mut reader = BodyReader {
        body,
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
    open: Option<OpenBlock<'a>>,
    found: Vec<Block>,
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
        let is_heading = is_heading(trimmed);
        let alone = is_heading || trimmed.starts_with('|');
        if trimmed.is_empty() || alone || fence.is_some() || is_list_item(trimmed) {
            self.close();
        }
        if trimmed.is_empty() {
            return;
        }
        if is_heading {
            self.push(Part::Heading, trimmed.to_string());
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
        self.push(part, text);
    }

    fn push(&mut self, part: Part, text: String) {
        self.found.push(Block {
            part,
            name: None,
            text,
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

fn is_heading(trimmed: &str) -> bool {
    let text = trimmed.trim_start_matches('#');
    let level = trimmed.len() - text.len();
    (1..=6).contains(&level) && text.starts_with([' ', '\t'])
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
