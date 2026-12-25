//! One deliverable read from its text (`docs/specs/2026-12-04-organization-deliverables.md`): a
//! document under `deliverables/` that the engineer's agent drafts from the folder. Its
//! frontmatter, its sections taken by order, each section's lines, each line's citations, and
//! whether it ends in the engineer's own `## Mine`. What a line rests on is `deliverables.rs`.

use icu_normalizer::ComposingNormalizerBorrowed;
use serde::Serialize;
use vault_document::Document;

use crate::organization_document::{
    OrganizationDocument, Unreadable, lines_with_headings, text_to_the_end_under,
};
use crate::shape::is_date;
use crate::source_text::squash;

/// The folder every deliverable lives in, one file to a deliverable, no subfolders.
pub const DELIVERABLES_DIR: &str = "deliverables";
/// The engineer's own last section: never judged, and never written by an agent.
pub const MINE: &str = "Mine";
const DELIVERABLE_KEYS: [&str; 3] = ["type", "title", "written"];

/// What a deliverable is, and so who reads it and which sections it holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum DeliverableKind {
    /// The weekly update to the customer's sponsor.
    Weekly,
    /// The pilot's scope, for the customer's sponsor.
    Scope,
    /// A note to the engineer's own product team.
    FieldNote,
}

impl DeliverableKind {
    pub const ALL: [Self; 3] = [Self::Weekly, Self::Scope, Self::FieldNote];

    pub fn parse(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.name() == name)
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Weekly => "weekly",
            Self::Scope => "scope",
            Self::FieldNote => "field-note",
        }
    }

    /// Whether each section, by its place, states (`true`) or proposes (`false`).
    pub fn sections_state(self) -> &'static [bool] {
        match self {
            Self::Weekly | Self::FieldNote => &[true, true, true, true, false],
            Self::Scope => &[true, true, false, false, false, false, true],
        }
    }

    /// Whether the customer reads it, so it must carry no speaker's words.
    pub fn for_customer(self) -> bool {
        matches!(self, Self::Weekly | Self::Scope)
    }
}

/// A deliverable's file as the folder read found it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeliverableFile {
    /// `deliverables/<name>.md`.
    pub path: String,
    /// The file's text, with any byte that is not UTF-8 replaced.
    pub text: String,
    /// Why the file is not readable as text, when it is not.
    pub unreadable: Option<String>,
}

impl DeliverableFile {
    pub fn from_bytes(path: String, bytes: Vec<u8>) -> Self {
        match String::from_utf8(bytes) {
            Ok(text) => Self {
                path,
                text,
                unreadable: None,
            },
            Err(error) => Self {
                path,
                text: String::from_utf8_lossy(error.as_bytes()).into_owned(),
                unreadable: Some(Unreadable::NotUtf8.to_string()),
            },
        }
    }

    pub fn unreadable(path: String, reason: String) -> Self {
        Self {
            path,
            text: String::new(),
            unreadable: Some(reason),
        }
    }
}

/// Whether the vault path `path` names a deliverable: `deliverables/<name>.md`, one segment, the
/// name not starting with `_` (the folder's furniture) or `.`.
pub fn is_deliverable_path(path: &str) -> bool {
    path.strip_suffix(".md")
        .and_then(|slug| slug.strip_prefix(DELIVERABLES_DIR))
        .and_then(|rest| rest.strip_prefix('/'))
        .is_some_and(|name| {
            !name.is_empty() && !name.contains(['/', '\\']) && !name.starts_with(['_', '.'])
        })
}

/// The text under `## Mine` of any file, to its end: what an agent's write must leave as it was.
pub fn mine_of(text: &str) -> String {
    text_to_the_end_under(text, MINE)
}

/// Why a file is not read as a deliverable.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DeliverableProblem {
    /// `unreadable`, `unreadableProperties`, `unknownKeys`, `missingTitle`, `badDate`, `badType`, `textBeforeSections` or `sectionCount`;
    /// the screen words each in the person's language.
    pub code: &'static str,
    /// What those words name: the keys, or the sections the file has and the number its type has.
    pub values: Vec<String>,
    /// The same in one English line, for the request that asks an agent to fix the file.
    pub detail: String,
}

impl DeliverableProblem {
    fn new(code: &'static str, values: Vec<String>, detail: impl Into<String>) -> Self {
        Self {
            code,
            values,
            detail: detail.into(),
        }
    }
}

/// A place a line cites, `[[<slug>#<says>]]`, as written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Citation {
    pub(crate) slug: String,
    pub(crate) says: String,
}

/// One line of a section.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ReadLine {
    /// As the reader sees it: citations dropped, a link shown as its label or its document's title.
    pub(crate) text: String,
    /// What the writer typed: citations and unlabelled links dropped, so a document's title never
    /// lends the line a number.
    pub(crate) own_text: String,
    pub(crate) citations: Vec<Citation>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ReadSection {
    pub(crate) heading: String,
    pub(crate) states: bool,
    pub(crate) lines: Vec<ReadLine>,
}

/// A deliverable read from its text. The frontmatter's fields are kept as far as they read, even
/// when the file breaks the shape.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ReadDeliverable {
    pub(crate) kind: Option<DeliverableKind>,
    pub(crate) title: Option<String>,
    pub(crate) written: Option<String>,
    /// `None` when the file could not be read.
    pub(crate) mine: Option<bool>,
    pub(crate) sections: Result<Vec<ReadSection>, DeliverableProblem>,
}

/// Reads `file`; `title_of` gives the title of an organization document by its slug, for a link
/// with no label. Linear in the file's length.
pub(crate) fn read_deliverable(
    file: &DeliverableFile,
    title_of: &impl Fn(&str) -> Option<String>,
) -> ReadDeliverable {
    let mut read = ReadDeliverable {
        kind: None,
        title: None,
        written: None,
        mine: None,
        sections: Ok(Vec::new()),
    };
    if let Some(reason) = &file.unreadable {
        read.sections = Err(DeliverableProblem::new(
            "unreadable",
            Vec::new(),
            reason.clone(),
        ));
        return read;
    }
    let document = Document::from_text(&file.text);
    let body = document.body();
    let (headings, preamble, mine) = split_sections(&body);
    read.mine = Some(mine);
    let frontmatter = match OrganizationDocument::read(file.text.as_str()) {
        Ok(document) => document,
        Err(reason) => {
            read.sections = Err(DeliverableProblem::new(
                "unreadableProperties",
                Vec::new(),
                reason.to_string(),
            ));
            return read;
        }
    };
    let text_of = |key: &str| {
        frontmatter
            .text(key)
            .map(str::trim)
            .filter(|text| !text.is_empty())
    };
    read.kind = text_of("type").and_then(DeliverableKind::parse);
    read.title = text_of("title").map(str::to_string);
    read.written = text_of("written")
        .filter(|day| is_date(day))
        .map(str::to_string);
    read.sections = shape_problem(&frontmatter, &read, headings.len(), preamble).map_or_else(
        || {
            let states = read.kind.map_or(&[][..], DeliverableKind::sections_state);
            Ok(headings
                .into_iter()
                .zip(states)
                .map(|((heading, lines), states)| ReadSection {
                    heading,
                    states: *states,
                    lines: lines_of(&lines)
                        .iter()
                        .map(|line| read_line(line, title_of))
                        .filter(|line| !line.text.is_empty() || !line.citations.is_empty())
                        .collect(),
                })
                .collect())
        },
        Err,
    );
    read
}

/// The first way the file breaks the shape, in the order frontmatter, type, sections.
fn shape_problem(
    frontmatter: &OrganizationDocument,
    read: &ReadDeliverable,
    sections: usize,
    preamble: bool,
) -> Option<DeliverableProblem> {
    let mut unknown: Vec<&str> = frontmatter
        .keys
        .iter()
        .map(|(key, _)| key.as_str())
        .filter(|key| !DELIVERABLE_KEYS.contains(key))
        .collect();
    unknown.sort_unstable();
    if !unknown.is_empty() {
        return Some(DeliverableProblem::new(
            "unknownKeys",
            vec![unknown.join(", ")],
            format!("keys the shape does not list: {}", unknown.join(", ")),
        ));
    }
    if read.title.is_none() {
        return Some(DeliverableProblem::new(
            "missingTitle",
            Vec::new(),
            "title is missing",
        ));
    }
    if read.written.is_none() {
        let written = frontmatter.text("written").unwrap_or_default();
        return Some(DeliverableProblem::new(
            "badDate",
            Vec::new(),
            format!("written \"{written}\" is not a date written YYYY-MM-DD"),
        ));
    }
    let Some(kind) = read.kind else {
        let kind = frontmatter.text("type").unwrap_or_default();
        return Some(DeliverableProblem::new(
            "badType",
            Vec::new(),
            format!("type \"{kind}\" is not weekly, scope or field-note"),
        ));
    };
    if preamble {
        return Some(DeliverableProblem::new(
            "textBeforeSections",
            Vec::new(),
            "text before the first ## section",
        ));
    }
    let expected = kind.sections_state().len();
    (sections != expected).then(|| {
        DeliverableProblem::new(
            "sectionCount",
            vec![sections.to_string(), expected.to_string()],
            format!(
                "{sections} sections, and a {} has {expected} before an optional ## {MINE}",
                kind.name()
            ),
        )
    })
}

/// A section's heading and its raw lines.
type RawSection<'a> = (String, Vec<&'a str>);

/// The body's `## ` sections in order, up to `## Mine`; whether anything but blank lines and
/// headings comes before the first; and whether there is a `## Mine`.
fn split_sections(body: &str) -> (Vec<RawSection<'_>>, bool, bool) {
    let mut sections: Vec<RawSection<'_>> = Vec::new();
    let mut preamble = false;
    for (line, heading) in lines_with_headings(body) {
        if heading == Some(MINE) {
            return (sections, preamble, true);
        }
        if let Some(heading) = heading {
            sections.push((heading.to_string(), Vec::new()));
            continue;
        }
        match sections.last_mut() {
            Some((_, lines)) => lines.push(line),
            None => preamble |= !line.trim().is_empty() && !is_heading(line),
        }
    }
    (sections, preamble, false)
}

/// A Markdown heading of any level: `#`s, then a space or the end.
fn is_heading(line: &str) -> bool {
    let trimmed = line.trim_start();
    let rest = trimmed.trim_start_matches('#');
    rest.len() < trimmed.len() && (rest.is_empty() || rest.starts_with([' ', '\t']))
}

/// `---`, `***` or `___`, spaced or not: a rule between blocks, never a line.
fn is_thematic_break(line: &str) -> bool {
    let marks: Vec<char> = line.chars().filter(|mark| !mark.is_whitespace()).collect();
    marks.len() >= 3
        && marks.first().is_some_and(|first| {
            matches!(first, '-' | '*' | '_') && marks.iter().all(|mark| mark == first)
        })
}

/// The text of a list item after its marker (`-`, `*`, `+`, or up to nine digits and `.` or `)`),
/// `None` for a line that starts no item.
fn list_item(line: &str) -> Option<&str> {
    let trimmed = line.trim_start();
    let after_bullet = trimmed.strip_prefix(['-', '*', '+']);
    let digits = trimmed.chars().take_while(char::is_ascii_digit).count();
    let after_number = (1..=9)
        .contains(&digits)
        .then(|| trimmed.get(digits..))
        .flatten()
        .and_then(|rest| rest.strip_prefix(['.', ')']));
    let rest = after_bullet.or(after_number)?;
    (rest.is_empty() || rest.starts_with([' ', '\t'])).then(|| rest.trim_start())
}

/// A section's lines: each list item, nested or not, with its continuation lines joined, and each
/// paragraph. A blank line, a heading or a rule ends a line and is none.
fn lines_of(raw: &[&str]) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    let mut open = false;
    for line in raw {
        if line.trim().is_empty() || is_heading(line) || is_thematic_break(line) {
            open = false;
            continue;
        }
        if let Some(item) = list_item(line) {
            lines.push(item.to_string());
            open = true;
            continue;
        }
        if let Some(current) = lines.last_mut().filter(|_| open) {
            current.push(' ');
            current.push_str(line.trim());
        } else {
            lines.push(line.trim().to_string());
            open = true;
        }
    }
    lines
}

/// One line's citations and its text without them. `[[slug#says]]` cites (a label after `|` stays
/// in the text); `[[slug]]` and `[[slug|label]]` name a document and cite nothing.
fn read_line(line: &str, title_of: &impl Fn(&str) -> Option<String>) -> ReadLine {
    let mut text = String::new();
    let mut own_text = String::new();
    let mut citations = Vec::new();
    let mut rest = line;
    while let Some(open) = rest.find("[[") {
        let inside = rest.get(open + 2..).unwrap_or_default();
        let Some(close) = inside.find("]]") else {
            break;
        };
        let before = rest.get(..open).unwrap_or_default();
        text.push_str(before);
        own_text.push_str(before);
        let reference = inside.get(..close).unwrap_or_default();
        rest = inside.get(close + 2..).unwrap_or_default();
        let (target, label) = match reference.split_once('|') {
            Some((target, label)) => (target.trim(), Some(label.trim())),
            None => (reference.trim(), None),
        };
        let (slug, says) = match target.split_once('#') {
            Some((slug, says)) => (slug.trim(), says.trim()),
            None => (target, ""),
        };
        if !says.is_empty() {
            citations.push(Citation {
                slug: slug.to_string(),
                says: says.to_string(),
            });
        }
        match label {
            Some(label) => {
                text.push_str(label);
                own_text.push_str(label);
            }
            None if says.is_empty() => {
                text.push_str(&title_of(slug).unwrap_or_else(|| slug.to_string()));
            }
            None => {}
        }
    }
    text.push_str(rest);
    own_text.push_str(rest);
    ReadLine {
        text: tidy(&text),
        own_text: tidy(&own_text),
        citations,
    }
}

/// Spaces squashed, and none left before closing punctuation where a citation was dropped.
fn tidy(text: &str) -> String {
    let mut tidied = String::new();
    for character in squash(text).chars() {
        if matches!(character, '.' | ',' | ';' | ':' | '!' | '?' | ')') && tidied.ends_with(' ') {
            tidied.pop();
        }
        tidied.push(character);
    }
    tidied
}

/// Each number of `text` as written and as compared: a maximal run of ASCII digits with the `,`
/// and `.` between them, compared without its `,` (so `3,500` is `3500`); a `.` that ends a
/// sentence is never part of one. The text is read in NFKC first, so a full-width `４５０` is the
/// number `450`, written so.
pub(crate) fn numbers_in(text: &str) -> Vec<(String, String)> {
    let text = ComposingNormalizerBorrowed::new_nfkc().normalize(text);
    let text = text.as_ref();
    let bytes = text.as_bytes();
    let digit_at = |at: usize| bytes.get(at).is_some_and(u8::is_ascii_digit);
    let mut numbers = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        if !digit_at(at) {
            at += 1;
            continue;
        }
        let start = at;
        while digit_at(at) || (matches!(bytes.get(at), Some(b',' | b'.')) && digit_at(at + 1)) {
            at += 1;
        }
        if let Some(written) = text.get(start..at) {
            numbers.push((written.to_string(), written.replace(',', "")));
        }
    }
    numbers
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(text: &str) -> DeliverableFile {
        DeliverableFile::from_bytes("deliverables/2026-11-25-weekly.md".into(), text.into())
    }

    fn titled(slug: &str) -> Option<String> {
        (slug == "organization/roles/lead").then(|| "Claims team lead".to_string())
    }

    fn read(text: &str) -> ReadDeliverable {
        read_deliverable(&file(text), &titled)
    }

    const WEEKLY: &str = "---\ntype: weekly\ntitle: Week\nwritten: 2026-11-25\n---\n\n## One\n\n- a [[organization/work/x#steps]]\n\n## Two\n\n## Three\n\n## Four\n\n## Five\n";

    fn problem(text: &str) -> Option<(&'static str, String)> {
        read(text)
            .sections
            .err()
            .map(|problem| (problem.code, problem.detail))
    }

    #[test]
    fn a_deliverable_is_one_file_directly_under_the_folder_that_is_not_furniture() {
        assert!(is_deliverable_path("deliverables/2026-11-25-weekly.md"));
        for outside in [
            "deliverables/_template.md",
            "deliverables/.hidden.md",
            "deliverables/2026/weekly.md",
            "deliverables/weekly.txt",
            "deliverables/.md",
            "organization/deliverables/weekly.md",
            "deliverablesx/weekly.md",
        ] {
            assert!(!is_deliverable_path(outside), "{outside}");
        }
    }

    #[test]
    fn the_sections_are_taken_by_order_whatever_their_headings_say() {
        let found = read(&WEEKLY.replace("## One", "## 지금 상황"));
        let sections = found.sections.unwrap();
        let headings: Vec<(&str, bool)> = sections
            .iter()
            .map(|section| (section.heading.as_str(), section.states))
            .collect();
        assert_eq!(
            headings,
            [
                ("지금 상황", true),
                ("Two", true),
                ("Three", true),
                ("Four", true),
                ("Five", false)
            ]
        );
        assert_eq!(found.kind, Some(DeliverableKind::Weekly));
        assert_eq!(found.mine, Some(false));
    }

    #[test]
    fn unknown_keys_an_unknown_kind_or_the_wrong_count_of_sections_is_a_problem_with_its_code() {
        assert_eq!(problem(WEEKLY), None);
        let extra = WEEKLY.replace("written:", "author: Dana\nwritten:");
        assert_eq!(problem(&extra).map(|found| found.0), Some("unknownKeys"));
        // Keyed `kind:` by mistake: the folder lists the file as breaking the shape, naming the key.
        let keyed_kind = WEEKLY.replace("type: weekly", "kind: weekly");
        assert_eq!(
            problem(&keyed_kind),
            Some(("unknownKeys", "keys the shape does not list: kind".into()))
        );
        let unknown_kind = WEEKLY.replace("type: weekly", "type: monthly");
        assert_eq!(problem(&unknown_kind).map(|found| found.0), Some("badType"));
        let six = format!("{WEEKLY}\n## Six\n");
        assert_eq!(problem(&six).map(|found| found.0), Some("sectionCount"));
        let four = WEEKLY.replace("## Five\n", "");
        assert_eq!(problem(&four).map(|found| found.0), Some("sectionCount"));
        let not_a_date = WEEKLY.replace("2026-11-25", "last Friday");
        assert_eq!(problem(&not_a_date).map(|found| found.0), Some("badDate"));
        assert_eq!(
            problem("## One\n").map(|found| found.0),
            Some("unreadableProperties")
        );
        let preamble = WEEKLY.replace("---\n\n## One", "---\n\nAn untitled sentence.\n\n## One");
        assert_eq!(
            problem(&preamble).map(|found| found.0),
            Some("textBeforeSections")
        );
        let title_heading = WEEKLY.replace("---\n\n## One", "---\n\n# Week\n\n## One");
        assert_eq!(problem(&title_heading), None);
    }

    #[test]
    fn a_finished_file_with_broken_properties_is_still_the_person_s() {
        let broken = "---\ntype: [weekly\n---\n\n## One\n\n## Mine\nSent.\n";
        let found = read(broken);
        assert!(found.sections.is_err());
        assert_eq!(found.mine, Some(true));
    }

    #[test]
    fn a_last_section_headed_mine_is_not_counted_and_runs_to_the_end() {
        let with_mine = format!("{WEEKLY}\n## Mine\nMy own note.\n\n## Later\nMore.\n");
        let found = read(&with_mine);
        assert_eq!(found.mine, Some(true));
        assert_eq!(found.sections.map(|sections| sections.len()), Ok(5));
        assert_eq!(mine_of(&with_mine), "My own note.\n\n## Later\nMore.");
        let mine_too_early = WEEKLY.replace("## Five\n", "## Mine\n");
        assert_eq!(
            problem(&mine_too_early).map(|found| found.0),
            Some("sectionCount")
        );
    }

    fn section_lines(body: &str) -> Vec<String> {
        let raw: Vec<&str> = body.lines().collect();
        lines_of(&raw)
    }

    #[test]
    fn a_line_is_a_list_item_with_its_continuation_or_a_paragraph_and_a_nested_item_is_its_own() {
        let body = "- first item\n  continued here\n  - nested item\n1. numbered item\n\nA paragraph\nthat wraps.\n\n### A sub-heading\n---\nAnother paragraph.\n";
        assert_eq!(
            section_lines(body),
            [
                "first item continued here",
                "nested item",
                "numbered item",
                "A paragraph that wraps.",
                "Another paragraph."
            ]
        );
    }

    #[test]
    fn a_citation_names_a_place_and_a_link_alone_names_a_document_and_cites_nothing() {
        let line = read_line(
            "About 3,500 arrive [[organization/work/claims#fact:monthly claims]]. Ask [[organization/roles/lead]], [[organization/roles/gone]] or [[organization/roles/lead|Rui]] about [[organization/decisions/x#decided_by|the owner]].",
            &titled,
        );
        assert_eq!(
            line.text,
            "About 3,500 arrive. Ask Claims team lead, organization/roles/gone or Rui about the owner."
        );
        assert_eq!(
            line.own_text,
            "About 3,500 arrive. Ask, or Rui about the owner."
        );
        assert_eq!(
            line.citations,
            [
                Citation {
                    slug: "organization/work/claims".into(),
                    says: "fact:monthly claims".into()
                },
                Citation {
                    slug: "organization/decisions/x".into(),
                    says: "decided_by".into()
                }
            ]
        );
    }

    #[test]
    fn a_number_is_a_run_of_digits_with_inner_separators_compared_without_commas() {
        let numbers: Vec<(String, String)> =
            numbers_in("About 3,500 a month, 18% late, 2.5 days, on 2026-11-25.");
        let compared: Vec<(&str, &str)> = numbers
            .iter()
            .map(|(written, compared)| (written.as_str(), compared.as_str()))
            .collect();
        assert_eq!(
            compared,
            [
                ("3,500", "3500"),
                ("18", "18"),
                ("2.5", "2.5"),
                ("2026", "2026"),
                ("11", "11"),
                ("25", "25")
            ]
        );
    }
}
