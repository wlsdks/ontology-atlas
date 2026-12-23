//! What the reader noticed in frontmatter it could not honour.

use serde::Serialize;

/// Which kind of fault a diagnostic reports. A person fixes both in the file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum DiagnosticCode {
    #[serde(rename = "malformed-frontmatter-line")]
    MalformedFrontmatterLine,
    #[serde(rename = "malformed-quoted-scalar")]
    MalformedQuotedScalar,
}

impl DiagnosticCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::MalformedFrontmatterLine => "malformed-frontmatter-line",
            Self::MalformedQuotedScalar => "malformed-quoted-scalar",
        }
    }
}

/// What is wrong with the line, for a reader who words it in a person's own language.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LineFault {
    /// No `key: value`, though the line is neither a comment nor blank.
    NoKeyValue,
    /// A `- item` under no key.
    ItemWithoutKey,
    /// Indented under a key it is no part of.
    IndentedUnderKey,
    UnsafeKey,
    /// A key that holds a list has one value.
    NotAList,
    QuoteNeverCloses,
    QuoteClosesEarly,
    /// `[` with no `]` after it.
    BracketNeverCloses,
    /// `{` with no `}` after it.
    BraceNeverCloses,
}

/// The mark that opens `value` as a list or a mapping and is never closed.
pub(super) fn unclosed_mark(value: &str) -> Option<LineFault> {
    if value.starts_with('[') && !value.contains(']') {
        Some(LineFault::BracketNeverCloses)
    } else if value.starts_with('{') && !value.contains('}') {
        Some(LineFault::BraceNeverCloses)
    } else {
        None
    }
}

/// A fault on one line of the file, counted from its first line: the opening `---` is line 1.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Diagnostic {
    pub code: DiagnosticCode,
    pub line: usize,
    pub message: String,
    #[serde(skip)]
    pub fault: LineFault,
}

impl Diagnostic {
    fn malformed_line(line: usize, fault: LineFault, message: String) -> Self {
        Self {
            code: DiagnosticCode::MalformedFrontmatterLine,
            line,
            message,
            fault,
        }
    }

    pub(super) fn must_use_key_value(line: usize) -> Self {
        Self::malformed_line(
            line,
            LineFault::NoKeyValue,
            format!("Frontmatter line {line} must use key: value syntax."),
        )
    }

    pub(super) fn list_item_without_key(line: usize) -> Self {
        Self::malformed_line(
            line,
            LineFault::ItemWithoutKey,
            format!("Frontmatter list item on line {line} has no parent key."),
        )
    }

    pub(super) fn indented_under(line: usize, key: &str) -> Self {
        Self::malformed_line(
            line,
            LineFault::IndentedUnderKey,
            format!(
                "Frontmatter line {line} is indented under `{key}:` but is not part of its value, so it is not read. To make it a key, start it where `{key}:` starts."
            ),
        )
    }

    pub(super) fn unsafe_key(line: usize, key: &str) -> Self {
        Self::malformed_line(
            line,
            LineFault::UnsafeKey,
            format!("Frontmatter line {line} uses unsafe object key `{key}`."),
        )
    }

    /// `key` opens a list or a mapping with `fault`'s mark and never closes it, so its value is read
    /// as the text it looks like.
    pub(super) fn unclosed_value(line: usize, key: &str, fault: LineFault) -> Self {
        let mark = if fault == LineFault::BraceNeverCloses {
            "{"
        } else {
            "["
        };
        Self::malformed_line(
            line,
            fault,
            format!(
                "Frontmatter line {line} `{key}:` opens `{mark}` and never closes it, so it is read as literal text. Close it, or put the value in quotes."
            ),
        )
    }

    /// `value` is what the relation holds instead, when it is text.
    pub(super) fn relation_not_a_list(line: usize, key: &str, value: Option<&str>) -> Self {
        Self::malformed_line(
            line,
            value.and_then(unclosed_mark).unwrap_or(LineFault::NotAList),
            format!("Frontmatter line {line} graph relation `{key}:` must be an array."),
        )
    }
}
