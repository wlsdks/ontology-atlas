//! One organization document read from its text: the frontmatter as YAML (the nested `claims`
//! list needs a real YAML reader), the body's headings, its open questions, the person's own
//! section, and the lines each claim occupies so a ruling edits only those.

use std::ops::Range;

use saphyr::{LoadableYamlNode, MarkedYaml, Scalar, YamlData};
use saphyr_parser::{Event, Parser, Span};
use vault_document::{Document, RawShape};

use answer_format::code_fence::{CodeFences, FencedLine};

use crate::shape::{MY_READING, OPEN_QUESTIONS, SECTIONS};

/// The largest frontmatter read: a real document's is a few kilobytes.
pub const FRONTMATTER_MAX_BYTES: usize = 256 * 1024;
/// The deepest nesting read: a document is a map holding `claims`, a list of maps (three levels).
/// A tree much deeper than this overflows the stack when it is dropped, which nothing can catch.
pub const FRONTMATTER_MAX_DEPTH: usize = 8;

/// What one frontmatter value is, as far as the rules ask: text (a scalar written as text), an
/// empty value, or a list or map.
#[derive(Debug, Clone, PartialEq)]
pub enum FieldValue {
    Text(String),
    Null,
    Nested,
}

impl FieldValue {
    pub fn text(&self) -> Option<&str> {
        match self {
            Self::Text(text) => Some(text),
            _ => None,
        }
    }

    /// Present and not empty: what `if value` means in the shape.
    pub fn is_filled(&self) -> bool {
        match self {
            Self::Text(text) => !text.is_empty(),
            Self::Null => false,
            Self::Nested => true,
        }
    }
}

/// One entry of `claims`, as written.
#[derive(Debug, Clone, PartialEq)]
pub struct RawClaim {
    /// `None` when the entry is not a map.
    pub fields: Option<Vec<(String, FieldValue)>>,
    /// The 1-based line of the region the entry's first key sits on, and its column in characters.
    pub line: usize,
    pub column: usize,
}

impl RawClaim {
    pub fn get(&self, key: &str) -> Option<&FieldValue> {
        self.fields
            .as_ref()?
            .iter()
            .find(|(held, _)| held == key)
            .map(|(_, value)| value)
    }

    pub fn text(&self, key: &str) -> Option<&str> {
        self.get(key).and_then(FieldValue::text)
    }

    pub fn has(&self, key: &str) -> bool {
        self.get(key).is_some()
    }

    /// What identifies the claim wherever it stands in its list, ruled out or not: a hash of its
    /// keys and values as written, its `ruled_out` apart. Two claims written the same share it.
    pub fn identity(&self) -> String {
        let mut written = String::new();
        for (key, value) in self.fields.iter().flatten() {
            if key == crate::shape::RULED_OUT {
                continue;
            }
            let (kind, text) = match value {
                FieldValue::Text(text) => ('t', text.as_str()),
                FieldValue::Null => ('n', ""),
                FieldValue::Nested => ('m', ""),
            };
            // Lengths first, so no text can stand for another key's.
            written.push_str(&format!("{}:{key}{kind}{}:{text}", key.len(), text.len()));
        }
        crate::hand_write::version_of(&written)
    }
}

/// An open question and the role that could answer it, from a trailing `(ask <slug>)`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct OpenQuestion {
    pub text: String,
    pub ask: Option<String>,
}

/// What `claims` holds.
#[derive(Debug, Clone, PartialEq)]
pub enum ClaimsField {
    Absent,
    List(Vec<RawClaim>),
    NotAList,
}

/// A document read from its text.
#[derive(Debug, Clone)]
pub struct OrganizationDocument {
    pub keys: Vec<(String, FieldValue)>,
    pub claims: ClaimsField,
    /// Every `## ` heading of the body up to and including `## My reading`, in order: what the
    /// person writes under My reading is theirs, headings included.
    pub headings: Vec<String>,
    pub open_questions: Vec<OpenQuestion>,
    /// The text from `## My reading` to the end of the file, LF line ends, trailing whitespace
    /// dropped.
    pub my_reading: String,
    /// The file's bytes, kept for an edit.
    pub raw: String,
    /// Where the frontmatter's lines sit in [`Self::raw`].
    pub region: Range<usize>,
    pub line_ending: &'static str,
}

/// Why a file is not read as a document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Unreadable {
    NoFrontmatter,
    NeverCloses,
    NotUtf8,
    NotYaml(String),
    NotAMap,
    FrontmatterTooLarge(usize),
    /// An anchor or an alias, which can make one short text stand for a very large value.
    AnchorOrAlias,
    TooDeep,
}

impl std::fmt::Display for Unreadable {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoFrontmatter => write!(formatter, "no frontmatter"),
            Self::NeverCloses => write!(formatter, "frontmatter never closes"),
            Self::NotUtf8 => write!(formatter, "the file is not UTF-8 text"),
            Self::NotYaml(reason) => write!(formatter, "frontmatter is not YAML: {reason}"),
            Self::NotAMap => write!(formatter, "frontmatter is not a map of keys"),
            Self::FrontmatterTooLarge(bytes) => write!(
                formatter,
                "frontmatter is {bytes} bytes, more than the {FRONTMATTER_MAX_BYTES} read"
            ),
            Self::AnchorOrAlias => write!(
                formatter,
                "frontmatter uses a YAML anchor or alias (& or *), which a document never needs"
            ),
            Self::TooDeep => write!(
                formatter,
                "frontmatter nests deeper than {FRONTMATTER_MAX_DEPTH} levels"
            ),
        }
    }
}

impl OrganizationDocument {
    pub fn get(&self, key: &str) -> Option<&FieldValue> {
        self.keys
            .iter()
            .find(|(held, _)| held == key)
            .map(|(_, value)| value)
    }

    pub fn text(&self, key: &str) -> Option<&str> {
        self.get(key).and_then(FieldValue::text)
    }

    pub fn claims(&self) -> &[RawClaim] {
        match &self.claims {
            ClaimsField::List(claims) => claims,
            _ => &[],
        }
    }

    /// Whether the person wrote anything under their own section.
    pub fn has_reading(&self) -> bool {
        !self.my_reading.is_empty()
    }

    /// The frontmatter's text.
    pub fn region_text(&self) -> &str {
        self.raw.get(self.region.clone()).unwrap_or_default()
    }

    /// Reads `bytes`. Linear in the file's length.
    pub fn read(bytes: impl Into<Vec<u8>>) -> Result<Self, Unreadable> {
        let document = Document::from_bytes(bytes);
        if !document.is_exact() {
            return Err(Unreadable::NotUtf8);
        }
        match document.shape() {
            RawShape::Framed => {}
            RawShape::Unclosed => return Err(Unreadable::NeverCloses),
            RawShape::Empty | RawShape::Plain => return Err(Unreadable::NoFrontmatter),
        }
        let parts = document.parts();
        // The parts are: byte-order mark, opening fence, the lines between, closing fence, body.
        let region_start: usize = parts.iter().take(2).map(|part| part.len()).sum();
        let region_length: usize = parts
            .iter()
            .skip(2)
            .take(parts.len().saturating_sub(4))
            .map(|part| part.len())
            .sum();
        let region = region_start..region_start + region_length;
        let region_text = document.raw().get(region.clone()).unwrap_or_default();
        let (keys, claims) = read_frontmatter(region_text)?;
        let body = document.body();
        let headings = headings(&body);
        Ok(Self {
            keys,
            claims,
            headings,
            open_questions: open_questions(&section(&body, OPEN_QUESTIONS)),
            my_reading: section(&body, MY_READING).trim_end().to_string(),
            line_ending: document.line_ending(),
            raw: document.raw().to_string(),
            region,
        })
    }
}

/// Refuses, from the parser's events alone and before any tree is built, a frontmatter that is too
/// large, holds an anchor or an alias, or nests too deep. Linear in the region; stops at the
/// first refusal.
fn refuse_unbounded(region: &str) -> Result<(), Unreadable> {
    if region.len() > FRONTMATTER_MAX_BYTES {
        return Err(Unreadable::FrontmatterTooLarge(region.len()));
    }
    let mut depth = 0usize;
    for event in Parser::new_from_str(region) {
        let (event, _) = event.map_err(|error| Unreadable::NotYaml(error.to_string()))?;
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
    /// The byte where each character starts, and one past the last.
    char_starts: Vec<usize>,
}

impl<'a> RegionText<'a> {
    fn new(text: &'a str) -> Self {
        let mut char_starts: Vec<usize> = text.char_indices().map(|(at, _)| at).collect();
        char_starts.push(text.len());
        Self { text, char_starts }
    }

    /// The text `span` covers, as written.
    fn of(&self, span: Span) -> Option<&'a str> {
        let start = *self.char_starts.get(span.start.index())?;
        let end = *self.char_starts.get(span.end.index())?;
        self.text.get(start..end)
    }
}

fn read_frontmatter(region: &str) -> Result<(Vec<(String, FieldValue)>, ClaimsField), Unreadable> {
    refuse_unbounded(region)?;
    let source = RegionText::new(region);
    let documents = MarkedYaml::load_from_str(region)
        .map_err(|error| Unreadable::NotYaml(error.to_string()))?;
    let Some(root) = documents.first() else {
        return Ok((Vec::new(), ClaimsField::Absent));
    };
    let entries = match &root.data {
        YamlData::Mapping(entries) => entries,
        YamlData::Value(Scalar::Null) => return Ok((Vec::new(), ClaimsField::Absent)),
        _ => return Err(Unreadable::NotAMap),
    };
    let mut keys = Vec::with_capacity(entries.len());
    let mut claims = ClaimsField::Absent;
    for (key, value) in entries {
        let name = key_text(key, &source);
        if name == "claims" {
            claims = match &value.data {
                YamlData::Sequence(items) => {
                    ClaimsField::List(items.iter().map(|item| raw_claim(item, &source)).collect())
                }
                YamlData::Value(Scalar::Null) => ClaimsField::List(Vec::new()),
                _ => ClaimsField::NotAList,
            };
        }
        keys.push((name, field_value(value, &source)));
    }
    Ok((keys, claims))
}

fn raw_claim(item: &MarkedYaml<'_>, source: &RegionText<'_>) -> RawClaim {
    let fields = match &item.data {
        YamlData::Mapping(entries) => Some(
            entries
                .iter()
                .map(|(key, value)| (key_text(key, source), field_value(value, source)))
                .collect(),
        ),
        _ => None,
    };
    RawClaim {
        fields,
        line: item.span.start.line(),
        column: item.span.start.col(),
    }
}

fn key_text(key: &MarkedYaml<'_>, source: &RegionText<'_>) -> String {
    match field_value(key, source) {
        FieldValue::Text(text) => text,
        _ => String::new(),
    }
}

/// A scalar as text. A number or a boolean is its text as written (`1.10`, `007`), which only an
/// unquoted scalar can be, so its span holds exactly that text.
fn field_value(node: &MarkedYaml<'_>, source: &RegionText<'_>) -> FieldValue {
    match &node.data {
        YamlData::Value(
            scalar @ (Scalar::Integer(_) | Scalar::FloatingPoint(_) | Scalar::Boolean(_)),
        ) => source
            .of(node.span)
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map_or_else(
                || scalar_text(scalar),
                |text| FieldValue::Text(text.to_string()),
            ),
        YamlData::Value(scalar) => scalar_text(scalar),
        YamlData::Representation(text, _, _) => FieldValue::Text(text.to_string()),
        YamlData::Tagged(_, inner) => field_value(inner, source),
        YamlData::Sequence(_) | YamlData::Mapping(_) => FieldValue::Nested,
        YamlData::Alias(_) | YamlData::BadValue => FieldValue::Null,
    }
}

fn scalar_text(scalar: &Scalar<'_>) -> FieldValue {
    match scalar {
        Scalar::Null => FieldValue::Null,
        Scalar::Boolean(flag) => FieldValue::Text(flag.to_string()),
        Scalar::Integer(number) => FieldValue::Text(number.to_string()),
        Scalar::FloatingPoint(number) => FieldValue::Text(number.to_string()),
        Scalar::String(text) => FieldValue::Text(text.to_string()),
    }
}

/// The text under `## My reading` of any file, read or not as a document.
pub fn my_reading_of(text: &str) -> String {
    text_to_the_end_under(text, MY_READING)
}

/// Whether an agent's write leaves a person's own section as it is on disk. The section is compared
/// below its heading and below the first line that spells it, in code or not: a fence that
/// was never closed makes code of all below it, and what a person wrote there is still theirs.
pub(crate) fn keeps_the_end_under(heading: &str, on_disk: &str, written: &str) -> bool {
    let below_the_spelling = |text: &str| {
        let document = Document::from_text(text);
        let body = document.body();
        let lines = body.lines().map(str::trim_end);
        let is_above = |line: &&str| line.strip_prefix("## ").map(str::trim) != Some(heading);
        let below: Vec<&str> = lines.skip_while(is_above).skip(1).collect();
        below.join("\n")
    };
    text_to_the_end_under(on_disk, heading) == text_to_the_end_under(written, heading)
        && below_the_spelling(on_disk).trim_end() == below_the_spelling(written).trim_end()
}

/// The body of any file from its first `## <heading>` line to the end, LF line ends, trailing
/// whitespace dropped: a person's own section, whatever headings they wrote under it.
pub(crate) fn text_to_the_end_under(text: &str, heading: &str) -> String {
    let document = Document::from_text(text);
    section_to_the_end(&document.body(), heading)
        .trim_end()
        .to_string()
}

/// The lines after the first `## <heading>` line, to the end.
fn section_to_the_end(body: &str, heading: &str) -> String {
    let mut text = String::new();
    for (line, _) in lines_with_headings(body)
        .skip_while(|(_, found)| *found != Some(heading))
        .skip(1)
    {
        text.push_str(line);
        text.push('\n');
    }
    text
}

/// Each line of `body`, with the heading it is when it is a `## ` line outside fenced code.
pub(crate) fn lines_with_headings(body: &str) -> impl Iterator<Item = (&str, Option<&str>)> {
    let mut fences = CodeFences::default();
    body.lines().map(move |line| {
        let heading = (fences.read(line) == FencedLine::Outside)
            .then(|| line.strip_prefix("## "))
            .flatten();
        (line, heading.map(str::trim))
    })
}

fn headings(body: &str) -> Vec<String> {
    let mut headings = Vec::new();
    for heading in lines_with_headings(body).filter_map(|(_, heading)| heading) {
        headings.push(heading.to_string());
        if heading == MY_READING {
            break;
        }
    }
    headings
}

/// The lines under `## <name>`: for My reading, everything to the end of the file; for another
/// section, up to the next of the three section headings.
fn section(body: &str, name: &str) -> String {
    let mut lines = lines_with_headings(body).skip_while(|(_, heading)| *heading != Some(name));
    if lines.next().is_none() {
        return String::new();
    }
    let runs_to_the_end = name == MY_READING;
    let is_in_section = |heading: Option<&str>| {
        runs_to_the_end || heading.is_none_or(|heading| !SECTIONS.contains(&heading))
    };
    let mut text = String::new();
    for (line, _) in lines.take_while(|(_, heading)| is_in_section(*heading)) {
        text.push_str(line);
        text.push('\n');
    }
    text
}

const ASK_OPENING: &str = "(ask ";

fn open_questions(section: &str) -> Vec<OpenQuestion> {
    section
        .lines()
        .filter_map(|line| line.strip_prefix("- "))
        .map(|line| {
            let line = line.trim();
            let asked = line
                .strip_suffix(')')
                .and_then(|rest| rest.rfind(ASK_OPENING).map(|at| (at, rest)))
                .and_then(|(at, rest)| {
                    let slug = rest.get(at + ASK_OPENING.len()..)?.trim();
                    let text = rest.get(..at)?.trim_end();
                    (!slug.is_empty() && !slug.contains(char::is_whitespace))
                        .then(|| (text.to_string(), slug.to_string()))
                });
            match asked {
                Some((text, slug)) => OpenQuestion {
                    text,
                    ask: Some(slug),
                },
                None => OpenQuestion {
                    text: line.to_string(),
                    ask: None,
                },
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOCUMENT: &str = "---\ntype: decision\ntitle: Refunds\nsummary: Who approves.\nclaims:\n  - says: threshold\n    value: 500\n    basis: written\n  - just text\n---\n\n## Summary\nText.\n\n## Open questions\n- Who signs above 900? (ask organization/roles/finance-lead)\n- Is there a form?\n\n## My reading\nMine.\n";

    #[test]
    fn a_number_keeps_the_digits_it_was_written_with() {
        let text = DOCUMENT.replace(
            "    value: 500\n",
            "    value: 1.10\n    name: 2.50\n    to: 007\n    since: 1e3\n    until: TRUE\n    by: \"1.10\"\n    when: 0x1F\n",
        );
        let document = OrganizationDocument::read(text).unwrap();
        let claim = &document.claims()[0];
        for (key, written) in [
            ("value", "1.10"),
            ("name", "2.50"),
            ("to", "007"),
            ("since", "1e3"),
            ("until", "TRUE"),
            ("by", "1.10"),
            ("when", "0x1F"),
        ] {
            assert_eq!(claim.text(key), Some(written), "{key}");
        }
    }

    #[test]
    fn reads_keys_claims_headings_questions_and_the_persons_section() {
        let document = OrganizationDocument::read(DOCUMENT).unwrap();
        assert_eq!(document.text("type"), Some("decision"));
        let claims = document.claims();
        assert_eq!(claims.len(), 2);
        assert_eq!(claims[0].text("value"), Some("500"));
        assert_eq!((claims[0].line, claims[0].column), (5, 4));
        assert!(claims[1].fields.is_none());
        assert_eq!(
            document.headings,
            ["Summary", "Open questions", "My reading"]
        );
        assert_eq!(
            document.open_questions,
            [
                OpenQuestion {
                    text: "Who signs above 900?".into(),
                    ask: Some("organization/roles/finance-lead".into())
                },
                OpenQuestion {
                    text: "Is there a form?".into(),
                    ask: None
                },
            ]
        );
        assert_eq!(document.my_reading, "Mine.");
        assert!(document.region_text().starts_with("type: decision\n"));
    }

    #[test]
    fn a_file_without_a_closed_frontmatter_or_with_broken_yaml_is_unreadable() {
        assert_eq!(
            OrganizationDocument::read("# Title\n").unwrap_err(),
            Unreadable::NoFrontmatter
        );
        assert_eq!(
            OrganizationDocument::read("---\ntype: unit\n").unwrap_err(),
            Unreadable::NeverCloses
        );
        assert!(matches!(
            OrganizationDocument::read("---\ntype: [unit\n---\n").unwrap_err(),
            Unreadable::NotYaml(_)
        ));
    }

    #[test]
    fn my_reading_runs_to_the_end_of_the_file_whatever_headings_the_person_wrote_under_it() {
        let text = format!("{DOCUMENT}\n## Later\nAfter the meeting.\n");
        let document = OrganizationDocument::read(text.as_str()).unwrap();
        assert_eq!(
            document.headings,
            ["Summary", "Open questions", "My reading"]
        );
        assert_eq!(document.my_reading, "Mine.\n\n## Later\nAfter the meeting.");
        assert_eq!(my_reading_of(&text), document.my_reading);
        let open = DOCUMENT.replace(
            "- Is there a form?\n",
            "- Is there a form?\n## Aside\n- Who keeps the form?\n",
        );
        let document = OrganizationDocument::read(open).unwrap();
        assert_eq!(document.open_questions.len(), 3);
        assert_eq!(
            document.headings,
            ["Summary", "Open questions", "Aside", "My reading"]
        );
    }

    /// Runs `read` on a thread with a 2 MiB stack, the size of a spawned thread's default, so a
    /// tree too deep to drop would abort this test rather than pass on a larger main stack.
    fn read_on_a_small_stack(text: String) -> Result<OrganizationDocument, Unreadable> {
        std::thread::Builder::new()
            .stack_size(2 * 1024 * 1024)
            .spawn(move || OrganizationDocument::read(text))
            .unwrap()
            .join()
            .unwrap()
    }

    #[test]
    fn a_hostile_frontmatter_is_refused_before_any_tree_is_built() {
        let nested = format!("---\n{}x\n---\n", "- ".repeat(100_000));
        assert!(nested.len() < FRONTMATTER_MAX_BYTES);
        assert_eq!(
            read_on_a_small_stack(nested).unwrap_err(),
            Unreadable::TooDeep
        );
        let flow = format!(
            "---\ntype: {}{}\n---\n",
            "[".repeat(100_000),
            "]".repeat(100_000)
        );
        // The parser's own limit on flow nesting may answer first; either way nothing is built.
        assert!(matches!(
            read_on_a_small_stack(flow).unwrap_err(),
            Unreadable::TooDeep | Unreadable::NotYaml(_)
        ));
        // Nested flow maps are refused by the depth guard, before the parser's own flow limit.
        let flow_maps = format!(
            "---\nclaims: {}x{}\n---\n",
            "{a: ".repeat(10_000),
            "}".repeat(10_000)
        );
        assert_eq!(
            read_on_a_small_stack(flow_maps).unwrap_err(),
            Unreadable::TooDeep
        );
        let multiplied = "---\na: &a [x, x, x]\nb: &b [*a, *a, *a]\nc: [*b, *b, *b]\n---\n";
        assert_eq!(
            read_on_a_small_stack(multiplied.into()).unwrap_err(),
            Unreadable::AnchorOrAlias
        );
        let anchored_only = "---\ntype: &t unit\n---\n";
        assert_eq!(
            read_on_a_small_stack(anchored_only.into()).unwrap_err(),
            Unreadable::AnchorOrAlias
        );
        let large = format!("---\ntitle: {}\n---\n", "a".repeat(FRONTMATTER_MAX_BYTES));
        assert!(matches!(
            read_on_a_small_stack(large).unwrap_err(),
            Unreadable::FrontmatterTooLarge(_)
        ));
        let read = read_on_a_small_stack(DOCUMENT.into()).unwrap();
        assert_eq!(read.claims().len(), 2);
    }
}
