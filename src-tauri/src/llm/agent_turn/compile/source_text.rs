//! What Atlas reads of a raw source without a parser: the formats it opens as text, the text it
//! hands the model with each paragraph numbered, and whether a citation's anchor is in that text.

use std::borrow::Cow;
use std::sync::LazyLock;

use answer_format::utf16;
use answer_format::whitespace::{is_line_terminator, is_whitespace, trim};
use regex::Regex;

/// Formats decoded as text.
pub(super) const READABLE_FORMATS: [&str; 9] = [
    "md", "markdown", "txt", "text", "csv", "tsv", "json", "html", "htm",
];

/// Formats refused by name, because they need a parser.
pub(super) const PARSER_FORMATS: [&str; 14] = [
    "pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "key", "pages", "numbers", "rtf", "odt",
    "ods", "odp",
];

/// UTF-16 units of one source the model is given. Five such reads fill the turn's budget.
pub(super) const SOURCE_TEXT_CHAR_CAP: usize = 8_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum SourceFormat {
    Text,
    Html,
    NeedsAParser,
    Unknown,
}

impl SourceFormat {
    pub(super) fn of(format: &str) -> SourceFormat {
        let lowered = trim(format).to_lowercase();
        let name = lowered.strip_prefix('.').unwrap_or(&lowered);
        match name {
            "html" | "htm" => SourceFormat::Html,
            _ if READABLE_FORMATS.contains(&name) => SourceFormat::Text,
            _ if PARSER_FORMATS.contains(&name) => SourceFormat::NeedsAParser,
            _ => SourceFormat::Unknown,
        }
    }
}

/// Why a path cannot name a source, by its shape alone; being in the folder is the second gate.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum PathProblem {
    Empty,
    ControlCharacter,
    Backslash,
    Absolute,
    NotAFile,
    RelativeSegment,
    OutsideSources,
}

impl PathProblem {
    pub(super) fn code(self) -> &'static str {
        match self {
            PathProblem::Empty => "empty-path",
            PathProblem::ControlCharacter => "control-character",
            PathProblem::Backslash => "backslash",
            PathProblem::Absolute => "absolute-path",
            PathProblem::NotAFile => "not-a-file",
            PathProblem::RelativeSegment => "relative-segment",
            PathProblem::OutsideSources => "outside-sources",
        }
    }
}

pub(super) fn path_problem(path: &str) -> Option<PathProblem> {
    let path = trim(path);
    let has_drive = matches!(path.as_bytes(), [letter, b':', ..] if letter.is_ascii_alphabetic());
    let mut segments = path.split('/');
    if path.is_empty() {
        Some(PathProblem::Empty)
    } else if path.contains(|character: char| character.is_ascii_control()) {
        Some(PathProblem::ControlCharacter)
    } else if path.contains('\\') {
        Some(PathProblem::Backslash)
    } else if path.starts_with(['/', '~']) || has_drive {
        Some(PathProblem::Absolute)
    } else if path.ends_with('/') {
        Some(PathProblem::NotAFile)
    } else if segments.clone().any(|part| matches!(part, "" | "." | "..")) {
        Some(PathProblem::RelativeSegment)
    } else if segments.next() != Some("sources") || segments.next().is_none() {
        Some(PathProblem::OutsideSources)
    } else {
        None
    }
}

/// The text of a source as far as the cap lets the model see it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct DecodedSource {
    pub text: String,
    /// UTF-16 units of the whole text, before the cap.
    pub total_chars: usize,
    pub truncated: bool,
}

/// O(bytes). A character the cap would cut in half is left out.
pub(super) fn decode(bytes: &[u8], format: SourceFormat) -> DecodedSource {
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    let decoded = String::from_utf8_lossy(bytes);
    let text: Cow<'_, str> = match format {
        SourceFormat::Html => Cow::Owned(strip_html(&decoded)),
        _ => decoded,
    };
    let total_chars = utf16::len(&text);
    let truncated = total_chars > SOURCE_TEXT_CHAR_CAP;
    DecodedSource {
        text: if truncated {
            utf16::prefix(&text, SOURCE_TEXT_CHAR_CAP).to_string()
        } else {
            text.into_owned()
        },
        total_chars,
        truncated,
    }
}

#[expect(
    clippy::expect_used,
    reason = "the patterns are constants, and every one is compiled by the tests"
)]
fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("a constant pattern")
}

/// Each step of `strip_html` in order. Every match is linear in the text, so a page of unclosed
/// tags costs one pass.
static HTML_STEPS: LazyLock<[(Regex, &'static str); 12]> = LazyLock::new(|| {
    // JavaScript's `\s`, which is not Rust's.
    const SPACE: &str =
        r"[\t-\r \u{a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}]";
    [
        (
            pattern(&format!(
                r"(?i-u:<script\b)[^>]*>(?s:.)*?(?i-u:</script){SPACE}*>"
            )),
            " ",
        ),
        (
            pattern(&format!(
                r"(?i-u:<style\b)[^>]*>(?s:.)*?(?i-u:</style){SPACE}*>"
            )),
            " ",
        ),
        (pattern(r"<!--(?s:.)*?-->"), " "),
        (
            pattern(&format!(
                r"(?i-u:</(?:p|div|section|article|li|tr|h[1-6]|blockquote)){SPACE}*>"
            )),
            "\n",
        ),
        (pattern(&format!(r"(?i-u:<br){SPACE}*/?>")), "\n"),
        (pattern("<[^>]*>"), " "),
        (pattern("(?i-u:&nbsp;)"), " "),
        (pattern("(?i-u:&lt;)"), "<"),
        (pattern("(?i-u:&gt;)"), ">"),
        (pattern("(?i-u:&quot;)"), "\""),
        (pattern("&#39;"), "'"),
        (pattern("(?i-u:&amp;)"), "&"),
    ]
});
static BLANKS: LazyLock<Regex> = LazyLock::new(|| pattern(r"[ \t]+"));
static LINE_RUNS: LazyLock<Regex> = LazyLock::new(|| pattern(r"\n{3,}"));

/// HTML without markup. A script's and a style's body go whole, and only the entities that change
/// meaning are decoded.
pub(super) fn strip_html(html: &str) -> String {
    let mut text = Cow::Borrowed(html);
    for (step, replacement) in HTML_STEPS.iter() {
        if let Cow::Owned(next) = step.replace_all(&text, regex::NoExpand(replacement)) {
            text = Cow::Owned(next);
        }
    }
    let spaced = BLANKS.replace_all(&text, " ");
    let lines = LINE_RUNS.replace_all(&spaced, "\n\n");
    let trimmed: Vec<&str> = lines.split('\n').map(trim).collect();
    trim(&trimmed.join("\n")).to_string()
}

/// What the text the model was given holds, so a citation of it can be checked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Measure {
    pub paragraphs: usize,
    pub lines: usize,
    pub headings: Vec<String>,
}

impl Measure {
    pub(super) fn of(text: &str) -> Measure {
        let mut headings: Vec<String> = Vec::new();
        for heading in text.split('\n').filter_map(heading_text) {
            let slug = dashed(heading);
            if !slug.is_empty() && !headings.contains(&slug) {
                headings.push(slug);
            }
        }
        Measure {
            paragraphs: paragraphs(text).len(),
            lines: if text.is_empty() {
                0
            } else {
                text.split('\n').count()
            },
            headings,
        }
    }

    /// Whether `anchor` names something in the text. A sheet's anchor never does: no format read
    /// here has sheets.
    pub(super) fn resolves(&self, anchor: &str) -> bool {
        let within = |digits: &str, last: usize| {
            digits.bytes().all(|byte| byte.is_ascii_digit())
                && digits
                    .parse::<usize>()
                    .is_ok_and(|number| (1..=last).contains(&number))
        };
        if let Some(digits) = anchor.strip_prefix('p') {
            within(digits, self.paragraphs)
        } else if let Some(digits) = anchor.strip_prefix(['l', 'r']) {
            within(digits, self.lines)
        } else if let Some(heading) = anchor.strip_prefix("h:") {
            self.headings.iter().any(|known| known == heading)
        } else {
            false
        }
    }
}

/// The text of a `#` to `######` heading line.
fn heading_text(line: &str) -> Option<&str> {
    let after = line.trim_start_matches('#');
    let level = line.len() - after.len();
    let text = trim(after);
    ((1..=6).contains(&level)
        && after.starts_with(is_whitespace)
        && !text.is_empty()
        && !text.contains(is_line_terminator))
    .then_some(text)
}

/// `Quarter plan` as `quarter-plan`: lower case, every other run of characters one dash.
pub(super) fn dashed(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for character in text.to_lowercase().chars() {
        if character.is_ascii_lowercase() || character.is_ascii_digit() {
            out.push(character);
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    out.truncate(out.trim_end_matches('-').len());
    out
}

/// The blocks between blank lines, trimmed, none empty: text is cut at each run of whitespace
/// that holds two line ends.
fn paragraphs(text: &str) -> Vec<&str> {
    let mut blocks = Vec::new();
    let mut start = 0;
    let mut gap: Option<(usize, usize)> = None;
    for (at, character) in text.char_indices() {
        if is_whitespace(character) {
            let (from, ends) = gap.unwrap_or((at, 0));
            gap = Some((from, ends + usize::from(character == '\n')));
        } else if let Some((from, ends)) = gap.take()
            && ends > 1
        {
            blocks.push(text.get(start..from).unwrap_or_default());
            start = at;
        }
    }
    blocks.push(text.get(start..).unwrap_or_default());
    blocks
        .into_iter()
        .map(trim)
        .filter(|block| !block.is_empty())
        .collect()
}

/// Each paragraph behind the number a citation of it must use.
pub(super) fn numbered(text: &str) -> String {
    paragraphs(text)
        .iter()
        .enumerate()
        .map(|(index, block)| format!("[p{}] {block}", index + 1))
        .collect::<Vec<_>>()
        .join("\n\n")
}
