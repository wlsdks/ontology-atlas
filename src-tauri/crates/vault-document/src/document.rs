//! One Markdown file read as a node: its frontmatter, its body, and where every part sits in the
//! bytes, so a later write replaces the lines it means to change and leaves every other byte as it
//! was.
//!
//! Nothing is normalised in the file: a byte-order mark, CRLF line endings, comments, blank lines,
//! the order and quoting of keys all stay in [`Document::raw`]. What a reader sees ([`Document::body`],
//! [`Document::frontmatter`]) is read from it, LF-only, the way agents have always seen it.

use std::borrow::Cow;
use std::ops::Range;

use crate::frontmatter::{Diagnostic, Frontmatter, Line, ReadEntry, read_block};

const BYTE_ORDER_MARK: char = '\u{feff}';

/// How a file opens, which decides what is read of it and what a validator says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RawShape {
    /// No bytes at all.
    Empty,
    /// No opening `---`: plain Markdown with no frontmatter.
    Plain,
    /// An opening `---` that no line closes: not read as a node.
    Unclosed,
    /// An opening and a closing `---` line.
    Framed,
}

/// A parsed file. Cheap to hold: the text once, the spans and the values read from it.
#[derive(Debug, Clone)]
pub struct Document {
    raw: String,
    /// Whether the file was valid UTF-8. When it was not, [`Document::raw`] holds the text with
    /// U+FFFD in place of each bad byte, and a write must refuse the file rather than save that.
    exact: bool,
    layout: Layout,
    frontmatter: Frontmatter,
    diagnostics: Vec<Diagnostic>,
}

#[derive(Debug, Clone)]
enum Layout {
    Empty,
    Plain { body_start: usize },
    Unclosed { body_start: usize },
    Framed(Framed),
}

#[derive(Debug, Clone)]
struct Framed {
    /// The opening fence line, with its line ending.
    opening: Range<usize>,
    /// Every line between the fences.
    region: Range<usize>,
    entries: Vec<EntrySpan>,
    closing: Range<usize>,
    body_start: usize,
}

/// A top-level key and the bytes of the whole lines it owns.
#[derive(Debug, Clone)]
struct EntrySpan {
    key: String,
    /// The key line and every line indented under it.
    range: Range<usize>,
    /// The part of `range` a new value replaces: the key line, and the lines under it when they
    /// are its value (a block), not stray lines under a value written on the key line.
    value_end: usize,
    /// Whether the reader kept the key (it refuses `__proto__` and its kind).
    kept: bool,
}

impl Document {
    /// Reads a file from its bytes. Bytes that are not UTF-8 become U+FFFD, as Node decodes them,
    /// and the document says so ([`Document::is_exact`]).
    ///
    /// A `Vec` is read in place; a slice is copied once.
    pub fn from_bytes(bytes: impl Into<Vec<u8>>) -> Self {
        match String::from_utf8(bytes.into()) {
            Ok(text) => Self::parse(text, true),
            Err(error) => Self::parse(
                String::from_utf8_lossy(error.as_bytes()).into_owned(),
                false,
            ),
        }
    }

    pub fn from_text(text: &str) -> Self {
        Self::parse(text.to_string(), true)
    }

    fn parse(raw: String, exact: bool) -> Self {
        let bom = if raw.starts_with(BYTE_ORDER_MARK) {
            BYTE_ORDER_MARK.len_utf8()
        } else {
            0
        };
        let (lines, closing) = frontmatter_lines(raw.get(bom..).unwrap_or_default(), bom);
        let (layout, frontmatter, diagnostics) = match (lines.first(), closing) {
            _ if raw.is_empty() => (Layout::Empty, Frontmatter::default(), Vec::new()),
            (Some(opening), Some(closing_index)) => {
                let between = lines.get(1..closing_index).unwrap_or_default();
                let read = read_block(between);
                let entries = read
                    .entries
                    .iter()
                    .filter_map(|entry| entry_span(entry, between))
                    .collect();
                let region_start = between.first().map_or(opening.end, |line| line.start);
                let closing_line = lines.get(closing_index).copied().unwrap_or(*opening);
                let framed = Framed {
                    opening: opening.start..opening.end,
                    region: region_start..closing_line.start,
                    entries,
                    closing: closing_line.start..closing_line.end,
                    body_start: closing_line.end,
                };
                (
                    Layout::Framed(framed),
                    Frontmatter::from_entries(read.entries),
                    read.diagnostics,
                )
            }
            (Some(first), None) if is_fence(first.text) => (
                Layout::Unclosed { body_start: bom },
                Frontmatter::default(),
                Vec::new(),
            ),
            _ => (
                Layout::Plain { body_start: bom },
                Frontmatter::default(),
                Vec::new(),
            ),
        };
        Self {
            raw,
            exact,
            layout,
            frontmatter,
            diagnostics,
        }
    }

    /// Every byte of the file as the text read from it.
    pub fn raw(&self) -> &str {
        &self.raw
    }

    /// Whether the file was valid UTF-8, so that writing [`Document::raw`] back changes no byte
    /// outside the lines a write means to change.
    pub fn is_exact(&self) -> bool {
        self.exact
    }

    pub fn shape(&self) -> RawShape {
        match self.layout {
            Layout::Empty => RawShape::Empty,
            Layout::Plain { .. } => RawShape::Plain,
            Layout::Unclosed { .. } => RawShape::Unclosed,
            Layout::Framed(_) => RawShape::Framed,
        }
    }

    pub fn frontmatter(&self) -> &Frontmatter {
        &self.frontmatter
    }

    /// The frontmatter alone, once the rest has been used.
    pub fn into_frontmatter(self) -> Frontmatter {
        self.frontmatter
    }

    pub fn diagnostics(&self) -> &[Diagnostic] {
        &self.diagnostics
    }

    /// The bytes of the body: everything after the closing fence line, or the whole file after its
    /// byte-order mark when there is no frontmatter.
    pub fn body_range(&self) -> Range<usize> {
        let start = match &self.layout {
            Layout::Empty => 0,
            Layout::Plain { body_start } | Layout::Unclosed { body_start } => *body_start,
            Layout::Framed(framed) => framed.body_start,
        };
        start..self.raw.len()
    }

    /// The body as readers see it: LF line endings only.
    pub fn body(&self) -> Cow<'_, str> {
        let body = self.raw.get(self.body_range()).unwrap_or_default();
        if body.contains("\r\n") {
            Cow::Owned(body.replace("\r\n", "\n"))
        } else {
            Cow::Borrowed(body)
        }
    }

    /// `\r\n` when the file has any, else `\n`: one CRLF makes a CRLF file, because a Windows editor
    /// appends CRLF from there on.
    pub fn line_ending(&self) -> &'static str {
        if self.raw.contains("\r\n") {
            "\r\n"
        } else {
            "\n"
        }
    }

    /// The bytes of the whole lines that go with the top-level `key`, the last time it is written:
    /// its line and every line indented under it, which a removal takes away.
    pub fn entry_range(&self, key: &str) -> Option<Range<usize>> {
        self.last_entry(key).map(|entry| entry.range.clone())
    }

    /// The bytes of the whole lines a new value of the top-level `key` replaces, the last time it
    /// is written: its line, and the lines under it when they are its value.
    pub fn value_range(&self, key: &str) -> Option<Range<usize>> {
        self.last_entry(key)
            .map(|entry| entry.range.start..entry.value_end)
    }

    /// Every top-level key a reader keeps, as often as it is written, and its
    /// [`Self::entry_range`]: one pass for a caller that wants them all.
    pub fn written_entries(&self) -> impl Iterator<Item = (&str, Range<usize>)> {
        let entries = match &self.layout {
            Layout::Framed(framed) => framed.entries.as_slice(),
            _ => &[],
        };
        entries
            .iter()
            .filter(|entry| entry.kept)
            .map(|entry| (entry.key.as_str(), entry.range.clone()))
    }

    /// How many times the top-level `key` is written: a reader sees the last one only.
    pub fn times_written(&self, key: &str) -> usize {
        match &self.layout {
            Layout::Framed(framed) => framed
                .entries
                .iter()
                .filter(|entry| entry.kept && entry.key == key)
                .count(),
            _ => 0,
        }
    }

    fn last_entry(&self, key: &str) -> Option<&EntrySpan> {
        let Layout::Framed(framed) = &self.layout else {
            return None;
        };
        framed
            .entries
            .iter()
            .rev()
            .find(|entry| entry.kept && entry.key == key)
    }

    /// Where a new key is added: the start of the closing fence line.
    pub fn insertion_point(&self) -> Option<usize> {
        match &self.layout {
            Layout::Framed(framed) => Some(framed.closing.start),
            _ => None,
        }
    }

    /// The file's text with `range` replaced, every other byte as it was. `None` when `range` is
    /// not inside the file on character boundaries.
    pub fn with_range_replaced(&self, range: Range<usize>, replacement: &str) -> Option<String> {
        let before = self.raw.get(..range.start)?;
        let after = self.raw.get(range.end..)?;
        let mut text = String::with_capacity(before.len() + replacement.len() + after.len());
        text.push_str(before);
        text.push_str(replacement);
        text.push_str(after);
        Some(text)
    }

    /// The parts of the file in order, each exactly the bytes it covers: the byte-order mark, the
    /// opening fence, every line between the fences, the closing fence and the body. Joined they
    /// are the file; a part that is not the bytes it names is a bug in the layout.
    pub fn parts(&self) -> Vec<&str> {
        let slice = |range: Range<usize>| self.raw.get(range).unwrap_or_default();
        match &self.layout {
            Layout::Empty => Vec::new(),
            Layout::Plain { body_start } | Layout::Unclosed { body_start } => {
                vec![slice(0..*body_start), slice(*body_start..self.raw.len())]
            }
            Layout::Framed(framed) => {
                let mut parts = vec![
                    slice(0..framed.opening.start),
                    slice(framed.opening.clone()),
                ];
                let mut cursor = framed.region.start;
                for entry in &framed.entries {
                    if entry.range.start > cursor {
                        parts.push(slice(cursor..entry.range.start));
                    }
                    parts.push(slice(entry.range.clone()));
                    cursor = entry.range.end;
                }
                if framed.region.end > cursor {
                    parts.push(slice(cursor..framed.region.end));
                }
                parts.push(slice(framed.closing.clone()));
                parts.push(slice(framed.body_start..self.raw.len()));
                parts
            }
        }
    }
}

/// The body of a file's bytes as [`Document::body`] gives it, found by the fences alone: what a
/// reader of the body needs, without parsing the frontmatter between them.
pub(crate) fn body_of_bytes(bytes: Vec<u8>) -> String {
    let raw = match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(error) => String::from_utf8_lossy(error.as_bytes()).into_owned(),
    };
    let body = raw.get(body_start(&raw)..).unwrap_or_default();
    if body.contains("\r\n") {
        body.replace("\r\n", "\n")
    } else if body.len() == raw.len() {
        raw
    } else {
        body.to_string()
    }
}

/// The file's lines as far as the closing fence, and that fence's index among them, when the first
/// line opens one; else the first line alone. The closing fence is found before any line is held,
/// so a file that never closes holds one line however long it is, and the body is never split.
fn frontmatter_lines(text: &str, offset: usize) -> (Vec<Line<'_>>, Option<usize>) {
    let mut each_line = Line::each_from(text, offset);
    let first: Vec<Line> = each_line.next().into_iter().collect();
    if !first.first().is_some_and(|line| is_fence(line.text)) {
        return (first, None);
    }
    let Some(closing) = each_line
        .position(|line| is_fence(line.text))
        .map(|at| at + 1)
    else {
        return (first, None);
    };
    (
        Line::each_from(text, offset).take(closing + 1).collect(),
        Some(closing),
    )
}

/// Where [`Document::body_range`] starts: after the closing fence line when the first line opens
/// one, else after the byte-order mark.
fn body_start(raw: &str) -> usize {
    let bom = if raw.starts_with(BYTE_ORDER_MARK) {
        BYTE_ORDER_MARK.len_utf8()
    } else {
        0
    };
    let mut lines = Line::each_from(raw.get(bom..).unwrap_or_default(), bom);
    match lines.next() {
        Some(first) if is_fence(first.text) => lines
            .find(|line| is_fence(line.text))
            .map_or(bom, |closing| closing.end),
        _ => bom,
    }
}

/// A fence line: `---` and nothing but spaces or tabs after it.
fn is_fence(text: &str) -> bool {
    text.strip_prefix("---").is_some_and(|rest| {
        rest.chars()
            .all(|character| character == ' ' || character == '\t')
    })
}

fn entry_span(entry: &ReadEntry, lines: &[Line<'_>]) -> Option<EntrySpan> {
    let first = lines.get(entry.first_line)?;
    let value_last = lines.get(entry.first_line + entry.line_count - 1)?;
    let owned_last = lines.get(entry.first_line + entry.owned_line_count - 1)?;
    Some(EntrySpan {
        key: entry.key.clone(),
        range: first.start..owned_last.end,
        value_end: value_last.end,
        kept: entry.value.is_some(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A file that opens a fence and never closes it holds only its first line, however many lines
    /// follow: a line held for each would cost a large file a record per line.
    #[test]
    fn an_unclosed_frontmatter_holds_its_first_line_alone() {
        let text = format!("---\n{}", "\n".repeat(100_000));
        let (lines, closing) = frontmatter_lines(&text, 0);
        assert_eq!(closing, None);
        assert_eq!((lines.len(), lines.capacity()), (1, 1));
        let closed = format!("---\n{}---\nbody\n", "a: 1\n".repeat(3));
        let (lines, closing) = frontmatter_lines(&closed, 0);
        assert_eq!(closing, Some(4));
        assert_eq!(lines.len(), 5);
        assert_eq!(Document::from_text(&text).shape(), RawShape::Unclosed);
    }

    #[test]
    fn a_key_owns_every_line_indented_under_it_and_no_nested_key_is_an_entry() {
        let text = "\u{feff}---\r\ntitle: Top\r\nblocks:\r\n  - id: a\r\n    title: Nested\r\n\r\n# note\r\nkind: k\r\n---\r\n";
        let document = Document::from_text(text);
        let range = document.entry_range("title").expect("the top-level title");
        assert_eq!(text.get(range), Some("title: Top\r\n"));
        let blocks = document.entry_range("blocks").expect("the list");
        assert_eq!(
            text.get(blocks.clone()),
            Some("blocks:\r\n  - id: a\r\n    title: Nested\r\n")
        );
        assert_eq!(document.value_range("blocks"), Some(blocks));
        assert_eq!(document.entry_range("id"), None);
        assert_eq!(
            document.parts().concat(),
            text,
            "[R-PERS-7] a person's file keeps its byte-order mark, line ends and blank lines"
        );
    }

    #[test]
    fn a_new_value_replaces_a_key_line_and_leaves_the_stray_lines_under_it() {
        let text = "---\nkind: capability\n  orphan line\n  nested: x\nslug: s\n---\n";
        let document = Document::from_text(text);
        let value = document.value_range("kind").expect("the kind");
        assert_eq!(text.get(value), Some("kind: capability\n"));
        let owned = document.entry_range("kind").expect("the kind");
        assert_eq!(
            text.get(owned),
            Some("kind: capability\n  orphan line\n  nested: x\n")
        );
        assert_eq!(document.frontmatter().text("nested"), None);
    }

    #[test]
    fn the_first_fence_after_the_opening_closes_the_frontmatter() {
        let framed = Document::from_text("---\ntitle: a\n---\nbody\n---\nmore\n");
        assert_eq!(framed.body(), "body\n---\nmore\n");
        assert_eq!(framed.frontmatter().text("title"), Some("a"));
        let unclosed = Document::from_text("---\ntitle: a\nbody\n");
        assert_eq!(unclosed.body(), "---\ntitle: a\nbody\n");
        assert_eq!(unclosed.frontmatter().text("title"), None);
        let plain = Document::from_text("body\n---\ntitle: a\n---\n");
        assert_eq!(plain.body(), "body\n---\ntitle: a\n---\n");
        assert_eq!(Document::from_text("").body(), "");
    }

    #[test]
    fn the_body_found_by_fences_is_the_parsed_documents_body() {
        let pieces: [&[u8]; 14] = [
            b"---",
            b"--- \t",
            b"----",
            b" ---",
            b"\n",
            b"\r\n",
            b"\r",
            b"title: a\n",
            b"key: [x, y\n",
            b"body text ",
            "\u{feff}".as_bytes(),
            "\u{c8fc}".as_bytes(),
            b"\xff",
            b"",
        ];
        let mut seed = 0x9E37_79B9_7F4A_7C15u64;
        let mut next = || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };
        let mut files: Vec<Vec<u8>> = vec![
            Vec::new(),
            b"---\n---\n".to_vec(),
            b"---\r\ntitle: a\r\n---\r\nbody\r\n".to_vec(),
            "\u{feff}---\ntitle: a\n---\nbody".as_bytes().to_vec(),
            b"---\ntitle: a\n".to_vec(),
            b"no frontmatter\n---\n".to_vec(),
        ];
        for _ in 0..4_000 {
            let count = usize::try_from(next() % 12).unwrap_or(0);
            let mut file = Vec::new();
            for _ in 0..count {
                let at = usize::try_from(next() % 14).unwrap_or(0);
                file.extend_from_slice(pieces.get(at).copied().unwrap_or_default());
            }
            files.push(file);
        }
        for file in files {
            assert_eq!(
                body_of_bytes(file.clone()),
                Document::from_bytes(file.clone()).body(),
                "{:?}",
                String::from_utf8_lossy(&file)
            );
        }
    }
}
