//! One organization document read from its text: the frontmatter as YAML (the nested `claims`
//! list needs a real YAML reader), the body's headings, its open questions, the person's own
//! section, and the lines each claim occupies so a ruling edits only those.

use std::ops::Range;

use saphyr::{LoadableYamlNode, MarkedYaml, Scalar, YamlData};
use vault_document::{Document, RawShape};

use crate::shape::{MY_READING, OPEN_QUESTIONS};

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
    /// Every `## ` heading of the body, in order.
    pub headings: Vec<String>,
    pub open_questions: Vec<OpenQuestion>,
    /// The text under `## My reading`, LF line ends, trailing whitespace dropped.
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
}

impl std::fmt::Display for Unreadable {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoFrontmatter => write!(formatter, "no frontmatter"),
            Self::NeverCloses => write!(formatter, "frontmatter never closes"),
            Self::NotUtf8 => write!(formatter, "the file is not UTF-8 text"),
            Self::NotYaml(reason) => write!(formatter, "frontmatter is not YAML: {reason}"),
            Self::NotAMap => write!(formatter, "frontmatter is not a map of keys"),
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
        let headings = body
            .lines()
            .filter_map(|line| line.strip_prefix("## "))
            .map(str::to_string)
            .collect();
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

fn read_frontmatter(region: &str) -> Result<(Vec<(String, FieldValue)>, ClaimsField), Unreadable> {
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
        let name = key_text(key);
        if name == "claims" {
            claims = match &value.data {
                YamlData::Sequence(items) => {
                    ClaimsField::List(items.iter().map(raw_claim).collect())
                }
                YamlData::Value(Scalar::Null) => ClaimsField::List(Vec::new()),
                _ => ClaimsField::NotAList,
            };
        }
        keys.push((name, field_value(value)));
    }
    Ok((keys, claims))
}

fn raw_claim(item: &MarkedYaml<'_>) -> RawClaim {
    let fields = match &item.data {
        YamlData::Mapping(entries) => Some(
            entries
                .iter()
                .map(|(key, value)| (key_text(key), field_value(value)))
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

fn key_text(key: &MarkedYaml<'_>) -> String {
    match field_value(key) {
        FieldValue::Text(text) => text,
        _ => String::new(),
    }
}

/// A scalar as text: a number as written in decimal, a boolean as `true` or `false`.
fn field_value(node: &MarkedYaml<'_>) -> FieldValue {
    match &node.data {
        YamlData::Value(scalar) => scalar_text(scalar),
        YamlData::Representation(text, _, _) => FieldValue::Text(text.to_string()),
        YamlData::Tagged(_, inner) => field_value(inner),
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
    let document = Document::from_text(text);
    section(&document.body(), MY_READING).trim_end().to_string()
}

/// The lines under `## <name>` up to the next `## ` heading.
fn section(body: &str, name: &str) -> String {
    let heading = format!("## {name}");
    let mut lines = body.lines().skip_while(|line| *line != heading);
    if lines.next().is_none() {
        return String::new();
    }
    let mut text = String::new();
    for line in lines.take_while(|line| !line.starts_with("## ")) {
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
}
