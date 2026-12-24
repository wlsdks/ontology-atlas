//! A shop's settled rules (`docs/specs/2026-12-24-rules-from-real-cases.md`, "Storage and run"):
//! `organization/rules/<kind>.md`, one append-only file per kind of inquiry and the only copy.
//!
//! The reader is strict: a section holding any line it does not know is reported whole as not
//! read, because half a rule can mean the opposite of the rule. An append changes no earlier byte
//! and is read back before it is accepted, so typed text never becomes a field or a heading.

use std::collections::{BTreeMap, BTreeSet};
use std::io;

use confined_files::VaultRoot;
use icu_normalizer::ComposingNormalizerBorrowed;
use serde::Serialize;
use vault_document::Document;

use crate::hand_write::{
    FileWrite, HAND_TITLE_MAX_CHARS, HandWrite, NAME_NUMBER_LIMIT, double_quoted, slug_of_title,
};
use crate::organization_document::OrganizationDocument;
use crate::shape::{Day, fact_name_key, visible_text};
use crate::source_text::composed_path;

/// The folder of the rules files. The organization reader skips it.
pub const RULES_DIR: &str = "organization/rules";
/// The `type:` of a rules file.
const RULES_TYPE: &str = "rules";
/// The file name of a kind whose title has no letter or digit.
const UNNAMED_KIND: &str = "rules";
/// The most names read from the folder; a shop has tens of kinds.
const RULES_NAMES_MAX: usize = 10_000;

const QUESTION: &str = "question";
const ANSWER: &str = "answer";
const WHERE: &str = "where";
const LOOKED_AT: &str = "replies looked at";
const DECIDED_BY: &str = "decided by";
const TYPED_BY: &str = "typed by";
const DAY: &str = "day";
const REPLACES: &str = "replaces";
const FIELDS: [&str; 8] = [
    QUESTION, ANSWER, WHERE, LOOKED_AT, DECIDED_BY, TYPED_BY, DAY, REPLACES,
];

/// The `answer:` of each kind of entry that is not the person's own words.
pub(crate) const FILLED_IN: &str = "filled in each time";
pub(crate) const PERSON_WRITES: &str = "a person writes the reply";
const AI_DRAFTS: &str = "the AI drafts";
const PERSON_REPLIES: &str = "a person replies";

/// Whether the vault path `path` names a rules file: `organization/rules/<name>.md`, one segment,
/// the name not starting with `_` (the folder's furniture) or `.`.
pub fn is_rules_path(path: &str) -> bool {
    path.strip_suffix(".md")
        .and_then(|slug| slug.strip_prefix(RULES_DIR))
        .and_then(|rest| rest.strip_prefix('/'))
        .is_some_and(|name| {
            !name.is_empty() && !name.contains(['/', '\\']) && !name.starts_with(['_', '.'])
        })
}

/// How a person settled a blank.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase")]
pub enum SettledAnswer {
    /// The rule, in the person's own words.
    Words { words: String },
    /// The value differs per order: the reply leaves it blank, and where to find it, when they said.
    FilledIn { place: Option<String> },
    /// A person writes the whole reply to this question; the AI writes none.
    PersonWrites,
}

/// What an entry of a rules file says.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum EntryAnswer {
    Settled(SettledAnswer),
    HandOver(HandOver),
}

/// Who answers the whole kind. Read here; nothing writes one yet.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum HandOver {
    AiDrafts { replies_looked_at: u32 },
    PersonReplies,
}

/// One entry of a rules file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleEntry {
    pub number: u32,
    /// The blank it settles, in a few words.
    pub blank: String,
    pub question: Option<String>,
    pub answer: EntryAnswer,
    pub decided_by: String,
    pub typed_by: String,
    pub day: Day,
    /// The earlier entry this one retires.
    pub replaces: Option<u32>,
}

/// Why a section is not read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum NotReadReason {
    /// Text above the first section, other than the file's own heading.
    OutsideSection,
    /// The heading is not `<number>. <blank>`.
    NoNumber,
    /// An earlier section has the same number; that one still counts.
    NumberUsedTwice,
    /// A line that is neither a quoted word, a known field nor empty.
    UnknownLine,
    FieldTwice,
    FieldMissing,
    /// Both words and an `answer:`, neither, an unknown `answer:`, or a field of another answer.
    Answer,
    Day,
    /// `replaces:` names no earlier section.
    Replaces,
}

/// A part of a rules file that is kept in it and counts as no rule.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotRead {
    /// The 1-based line of the file it starts on.
    pub line: usize,
    /// That line, without `## `.
    pub heading: String,
    pub reason: NotReadReason,
}

/// Why a whole file is not read as a rules file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RulesFileProblem {
    /// Its text or its frontmatter cannot be read: why.
    Unreadable(String),
    /// Its `type:` is not `rules`.
    NotRules,
    NoTitle,
}

impl RulesFileProblem {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Unreadable(_) => "unreadable",
            Self::NotRules => "not-rules",
            Self::NoTitle => "no-title",
        }
    }
}

/// A rules file, read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RulesFile {
    /// The kind of inquiry.
    pub title: String,
    pub entries: Vec<RuleEntry>,
    pub not_read: Vec<NotRead>,
    /// The highest number any section carries, read or not.
    #[serde(skip)]
    highest: u32,
}

impl RuleEntry {
    /// The person's answer, `None` when the entry is about who answers the whole kind.
    pub fn settled(&self) -> Option<&SettledAnswer> {
        match &self.answer {
            EntryAnswer::Settled(answer) => Some(answer),
            EntryAnswer::HandOver(_) => None,
        }
    }
}

impl RulesFile {
    /// Reads a rules file. Linear in its length but for the ordered set of numbers.
    pub fn read(text: &str) -> Result<Self, RulesFileProblem> {
        let frontmatter = OrganizationDocument::read(text)
            .map_err(|reason| RulesFileProblem::Unreadable(reason.to_string()))?;
        if frontmatter.text("type") != Some(RULES_TYPE) {
            return Err(RulesFileProblem::NotRules);
        }
        let title = visible_text(frontmatter.text("title").unwrap_or_default());
        if title.is_empty() {
            return Err(RulesFileProblem::NoTitle);
        }
        let mut file = Self {
            title,
            entries: Vec::new(),
            not_read: Vec::new(),
            highest: 0,
        };
        let body_start = Document::from_text(text).body_range().start;
        let (above, body) = text.split_at_checked(body_start).unwrap_or(("", text));
        file.read_sections(body, above.matches('\n').count() + 1);
        Ok(file)
    }

    fn read_sections(&mut self, body: &str, first_line: usize) {
        let mut sections: Vec<(usize, &str, Vec<&str>)> = Vec::new();
        let mut headed = false;
        for (at, line) in body.lines().enumerate() {
            if let Some(heading) = line.strip_prefix("## ") {
                sections.push((first_line + at, heading.trim(), Vec::new()));
            } else if let Some((_, _, lines)) = sections.last_mut() {
                lines.push(line);
            } else if !headed && line.starts_with("# ") {
                headed = true;
            } else if !line.trim().is_empty() {
                self.not_read.push(NotRead {
                    line: first_line + at,
                    heading: line.trim().to_string(),
                    reason: NotReadReason::OutsideSection,
                });
            }
        }
        let mut seen = BTreeSet::new();
        for (line, heading, lines) in sections {
            let numbered = heading
                .split_once(". ")
                .and_then(|(number, blank)| Some((written_number(number)?, blank.trim())));
            let read = match numbered {
                None => Err(NotReadReason::NoNumber),
                Some((number, _)) if seen.contains(&number) => Err(NotReadReason::NumberUsedTwice),
                Some((number, blank)) => read_section(number, blank, &lines, &seen),
            };
            // A number counts as used even when the rest of its section is not read.
            seen.extend(numbered.map(|(number, _)| number));
            match read {
                Ok(entry) => self.entries.push(entry),
                Err(reason) => self.not_read.push(NotRead {
                    line,
                    heading: heading.to_string(),
                    reason,
                }),
            }
        }
        self.highest = seen.last().copied().unwrap_or_default();
    }

    /// The entries no later one replaces, in file order. Two that differ both stand.
    pub fn standing(&self) -> impl Iterator<Item = &RuleEntry> {
        let retired: BTreeSet<u32> = self
            .entries
            .iter()
            .filter_map(|entry| entry.replaces)
            .collect();
        self.entries
            .iter()
            .filter(move |entry| !retired.contains(&entry.number))
    }
}

/// `text` as a number written the one way Atlas writes it: no sign, no leading zero.
fn written_number(text: &str) -> Option<u32> {
    let number: u32 = text.parse().ok()?;
    (number.to_string() == text).then_some(number)
}

/// The section `number`, under the numbers of the sections `above` it.
fn read_section(
    number: u32,
    blank: &str,
    lines: &[&str],
    above: &BTreeSet<u32>,
) -> Result<RuleEntry, NotReadReason> {
    let SectionLines { words, fields } = SectionLines::read(lines)?;
    let field = |name: &str| fields.get(name).cloned();
    let needed = |name: &str| field(name).ok_or(NotReadReason::FieldMissing);
    let answer = match (words, fields.get(ANSWER).map(String::as_str)) {
        (Some(words), None) => EntryAnswer::Settled(SettledAnswer::Words { words }),
        (None, Some(FILLED_IN)) => EntryAnswer::Settled(SettledAnswer::FilledIn {
            place: field(WHERE),
        }),
        (None, Some(PERSON_WRITES)) => EntryAnswer::Settled(SettledAnswer::PersonWrites),
        (None, Some(AI_DRAFTS)) => EntryAnswer::HandOver(HandOver::AiDrafts {
            replies_looked_at: written_number(&needed(LOOKED_AT)?).ok_or(NotReadReason::Answer)?,
        }),
        (None, Some(PERSON_REPLIES)) => EntryAnswer::HandOver(HandOver::PersonReplies),
        _ => return Err(NotReadReason::Answer),
    };
    let takes_place = matches!(answer, EntryAnswer::Settled(SettledAnswer::FilledIn { .. }));
    let takes_count = matches!(answer, EntryAnswer::HandOver(HandOver::AiDrafts { .. }));
    if (fields.contains_key(WHERE) && !takes_place)
        || (fields.contains_key(LOOKED_AT) && !takes_count)
    {
        return Err(NotReadReason::Answer);
    }
    let replaces = match fields.get(REPLACES) {
        None => None,
        Some(replaced) => Some(
            written_number(replaced)
                .filter(|replaced| above.contains(replaced))
                .ok_or(NotReadReason::Replaces)?,
        ),
    };
    Ok(RuleEntry {
        number,
        blank: visible_text(blank),
        question: field(QUESTION),
        answer,
        decided_by: needed(DECIDED_BY)?,
        typed_by: needed(TYPED_BY)?,
        day: Day::parse(&needed(DAY)?).ok_or(NotReadReason::Day)?,
        replaces,
    })
}

/// A section's lines: the quoted words, and the fields.
struct SectionLines<'a> {
    words: Option<String>,
    fields: BTreeMap<&'a str, String>,
}

impl<'a> SectionLines<'a> {
    fn read(lines: &[&'a str]) -> Result<Self, NotReadReason> {
        let mut words: Vec<&str> = Vec::new();
        let mut words_ended = false;
        let mut fields = BTreeMap::new();
        for line in lines {
            let quoted = line
                .strip_prefix("> ")
                .or_else(|| (line.trim_end() == ">").then_some(""));
            if let Some(quoted) = quoted {
                // Words in two places could be two rules.
                if words_ended {
                    return Err(NotReadReason::UnknownLine);
                }
                words.push(quoted);
                continue;
            }
            words_ended = !words.is_empty();
            if line.trim().is_empty() {
                continue;
            }
            let (name, value) = line
                .strip_prefix("- ")
                .and_then(|field| field.split_once(": "))
                .filter(|(name, value)| FIELDS.contains(name) && !visible_text(value).is_empty())
                .ok_or(NotReadReason::UnknownLine)?;
            if fields.insert(name, visible_text(value)).is_some() {
                return Err(NotReadReason::FieldTwice);
            }
        }
        let words = words.join("\n");
        Ok(Self {
            words: (!words.trim().is_empty()).then_some(words),
            fields,
        })
    }
}

/// The section of `entry`, as the file holds it.
fn section_text(entry: &RuleEntry) -> String {
    let mut text = format!("## {}. {}\n\n", entry.number, entry.blank);
    if let EntryAnswer::Settled(SettledAnswer::Words { words }) = &entry.answer {
        for line in words_of(words).lines() {
            text.push_str(if line.is_empty() { ">" } else { "> " });
            text.push_str(line);
            text.push('\n');
        }
        text.push('\n');
    }
    let mut field = |name: &str, value: &str| text.push_str(&format!("- {name}: {value}\n"));
    if let Some(question) = &entry.question {
        field(QUESTION, question);
    }
    match &entry.answer {
        EntryAnswer::Settled(SettledAnswer::Words { .. }) => {}
        EntryAnswer::Settled(SettledAnswer::FilledIn { place }) => {
            field(ANSWER, FILLED_IN);
            if let Some(place) = place {
                field(WHERE, place);
            }
        }
        EntryAnswer::Settled(SettledAnswer::PersonWrites) => field(ANSWER, PERSON_WRITES),
        EntryAnswer::HandOver(HandOver::AiDrafts { replies_looked_at }) => {
            field(ANSWER, AI_DRAFTS);
            field(LOOKED_AT, &replies_looked_at.to_string());
        }
        EntryAnswer::HandOver(HandOver::PersonReplies) => field(ANSWER, PERSON_REPLIES),
    }
    field(DECIDED_BY, &entry.decided_by);
    field(TYPED_BY, &entry.typed_by);
    field(DAY, entry.day.as_str());
    if let Some(replaced) = entry.replaces {
        field(REPLACES, &replaced.to_string());
    }
    text
}

/// A rules file and its place.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RulesDocument {
    pub path: String,
    pub text: String,
    pub file: RulesFile,
}

/// Every rules file of a folder, in path order.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct RulesFolder {
    pub documents: Vec<RulesDocument>,
    /// The path of each file that is not read, and why.
    pub not_read: Vec<(String, RulesFileProblem)>,
}

impl RulesFolder {
    /// `files`: each path with its text, or why it cannot be read as text.
    pub fn of(files: impl IntoIterator<Item = (String, Result<String, String>)>) -> Self {
        let mut folder = Self::default();
        for (path, text) in files {
            let read = text
                .map_err(RulesFileProblem::Unreadable)
                .and_then(|text| RulesFile::read(&text).map(|file| (text, file)));
            match read {
                Ok((text, file)) => folder.documents.push(RulesDocument { path, text, file }),
                Err(problem) => folder.not_read.push((path, problem)),
            }
        }
        folder
            .documents
            .sort_by(|left, right| left.path.cmp(&right.path));
        folder.not_read.sort_by(|left, right| left.0.cmp(&right.0));
        folder
    }

    /// The rules files of `root`; none when the folder is not there.
    pub fn read(root: &VaultRoot) -> io::Result<Self> {
        let names = match root.list_names(RULES_DIR, RULES_NAMES_MAX) {
            Ok(names) => names,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(error) => return Err(error),
        };
        Ok(Self::of(
            names
                .into_iter()
                .filter(|entry| !entry.is_folder)
                .map(|entry| format!("{RULES_DIR}/{}", entry.name))
                .filter(|path| is_rules_path(path))
                .map(|path| {
                    let text = read_text(root, &path);
                    (path, text)
                }),
        ))
    }

    /// Every standing entry with who decided and who typed it, in the words of the files, for the
    /// clipboard. Empty when nothing stands.
    pub fn copy_text(&self) -> String {
        let mut kinds = Vec::new();
        for RulesDocument { file, .. } in &self.documents {
            let sections: Vec<String> = file
                .standing()
                .map(|entry| {
                    // The entry it replaced is not in the copy.
                    section_text(&RuleEntry {
                        replaces: None,
                        ..entry.clone()
                    })
                })
                .collect();
            if !sections.is_empty() {
                kinds.push(format!("# {}\n\n{}", file.title, sections.join("\n")));
            }
        }
        kinds.join("\n")
    }
}

fn read_text(root: &VaultRoot, path: &str) -> Result<String, String> {
    let slug = path.strip_suffix(".md").unwrap_or(path);
    let file = root.read_path(slug).map_err(|error| error.to_string())?;
    let snapshot = file
        .read_snapshot()
        .map_err(|error| error.to_string())?
        .ok_or("the file is gone")?;
    String::from_utf8(snapshot.bytes).map_err(|_| "the file is not UTF-8 text".to_string())
}

/// A person's answer to one blank of the kind `kind`.
#[derive(Debug, Clone, Copy)]
pub struct RuleRequest<'a> {
    pub kind: &'a str,
    pub blank: &'a str,
    pub question: Option<&'a str>,
    pub answer: &'a SettledAnswer,
    pub decided_by: &'a str,
    pub typed_by: &'a str,
    pub today: &'a Day,
    /// The standing entry of the same kind this one retires.
    pub replaces: Option<u32>,
}

/// Why a rule was not kept.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RuleRefusal {
    /// The kind's title is empty or longer than [`HAND_TITLE_MAX_CHARS`].
    Kind,
    /// The blank's name is empty, too long, or holds the `[[` or `]]` that marks a blank.
    Blank,
    /// The rule has no words.
    Words,
    DecidedBy,
    TypedBy,
    /// The entry to retire does not stand in this kind's file.
    Replaces(u32),
    /// The file this kind would be written beside cannot be read: its path.
    NotReadable(String),
    /// Every numbered name up to [`NAME_NUMBER_LIMIT`] is taken, or the file's last number is used.
    NoFreeName(String),
    /// The file would not read back as it was with this one entry more: its path.
    ReadBack(String),
}

impl RuleRefusal {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Kind => "kind",
            Self::Blank => "blank",
            Self::Words => "words",
            Self::DecidedBy => "decided-by",
            Self::TypedBy => "typed-by",
            Self::Replaces(_) => "replaces",
            Self::NotReadable(_) => "not-readable",
            Self::NoFreeName(_) => "no-free-name",
            Self::ReadBack(_) => "read-back",
        }
    }
}

/// A rule ready to be written; its write's receipt is what Undo takes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewRule {
    pub path: String,
    pub number: u32,
    pub write: HandWrite,
}

/// Appends the person's answer to its kind's file, which is made when the kind has none. `taken`
/// says whether anything on disk already has a path.
pub fn new_rule(
    folder: &RulesFolder,
    request: &RuleRequest<'_>,
    taken: impl Fn(&str) -> bool,
) -> Result<NewRule, RuleRefusal> {
    let kind = name_of(request.kind).ok_or(RuleRefusal::Kind)?;
    let key = fact_name_key(&kind);
    let held = folder
        .documents
        .iter()
        .find(|document| fact_name_key(&document.file.title) == key);
    let (path, before) = match held {
        Some(document) => (document.path.clone(), Some(document.text.as_str())),
        None => (free_path(folder, &kind, taken)?, None),
    };
    let (number, after) = match before {
        Some(text) => append(&path, text, request)?,
        None => append(&path, &empty_file(&kind), request)?,
    };
    Ok(NewRule {
        number,
        write: HandWrite {
            files: vec![FileWrite {
                path: path.clone(),
                before: before.map(str::to_string),
                after: Some(after),
            }],
        },
        path,
    })
}

/// A typed name on one line, `None` when it is empty or too long.
fn name_of(typed: &str) -> Option<String> {
    let name = visible_text(typed);
    (1..=HAND_TITLE_MAX_CHARS)
        .contains(&name.chars().count())
        .then_some(name)
}

fn empty_file(kind: &str) -> String {
    format!(
        "---\ntype: {RULES_TYPE}\ntitle: {}\n---\n\n# {kind}\n",
        double_quoted(kind)
    )
}

/// The path of a new kind's file. Two titles can make one slug (`3%` and `3`), so a slug another file has takes a number.
fn free_path(
    folder: &RulesFolder,
    kind: &str,
    taken: impl Fn(&str) -> bool,
) -> Result<String, RuleRefusal> {
    let base = slug_of_title(kind).unwrap_or_else(|| UNNAMED_KIND.to_string());
    let first = format!("{RULES_DIR}/{base}.md");
    // The file that cannot be read may be this kind's own; a second one would split its rules.
    if let Some((path, _)) = folder
        .not_read
        .iter()
        .find(|(path, _)| *composed_path(path) == *first)
    {
        return Err(RuleRefusal::NotReadable(path.clone()));
    }
    let used = |path: &str| {
        let is_path = |held: &str| *composed_path(held) == *path;
        taken(path)
            || folder.documents.iter().any(|held| is_path(&held.path))
            || folder.not_read.iter().any(|(held, _)| is_path(held))
    };
    std::iter::once(first)
        .chain((2..=NAME_NUMBER_LIMIT).map(|number| format!("{RULES_DIR}/{base}-{number}.md")))
        .find(|path| !used(path))
        .ok_or(RuleRefusal::NoFreeName(base))
}

/// The person's words with every kind of line break one `\n`, composed (NFC), without control
/// characters, spaces at a line's end, or empty lines around them.
fn words_of(typed: &str) -> String {
    let composed = ComposingNormalizerBorrowed::new_nfc().normalize(typed);
    let unified = composed.replace("\r\n", "\n").replace(
        ['\r', '\u{B}', '\u{C}', '\u{85}', '\u{2028}', '\u{2029}'],
        "\n",
    );
    let lines: Vec<String> = unified
        .split('\n')
        .map(|line| {
            let shown: String = line
                .chars()
                .filter(|character| *character == '\t' || !character.is_control())
                .collect();
            shown.trim_end().to_string()
        })
        .collect();
    lines.join("\n").trim_matches('\n').to_string()
}

/// `text` with the entry `request` makes after it, and that entry's number. Every byte of `text`
/// stays, and the result is read back.
fn append(path: &str, text: &str, request: &RuleRequest<'_>) -> Result<(u32, String), RuleRefusal> {
    let was = RulesFile::read(text).map_err(|_| RuleRefusal::NotReadable(path.to_string()))?;
    if let Some(replaced) = request.replaces
        && !was.standing().any(|entry| entry.number == replaced)
    {
        return Err(RuleRefusal::Replaces(replaced));
    }
    let optional = |typed: Option<&str>| typed.map(visible_text).filter(|typed| !typed.is_empty());
    let answer = match request.answer {
        SettledAnswer::Words { words } => SettledAnswer::Words {
            words: Some(words_of(words))
                .filter(|words| !visible_text(words).is_empty())
                .ok_or(RuleRefusal::Words)?,
        },
        SettledAnswer::FilledIn { place } => SettledAnswer::FilledIn {
            place: optional(place.as_deref()),
        },
        SettledAnswer::PersonWrites => SettledAnswer::PersonWrites,
    };
    let entry = RuleEntry {
        number: was
            .highest
            .checked_add(1)
            .ok_or_else(|| RuleRefusal::NoFreeName(path.to_string()))?,
        blank: name_of(request.blank)
            .filter(|name| !name.contains("[[") && !name.contains("]]"))
            .ok_or(RuleRefusal::Blank)?,
        question: optional(request.question),
        answer: EntryAnswer::Settled(answer),
        decided_by: optional(Some(request.decided_by)).ok_or(RuleRefusal::DecidedBy)?,
        typed_by: optional(Some(request.typed_by)).ok_or(RuleRefusal::TypedBy)?,
        day: request.today.clone(),
        replaces: request.replaces,
    };
    let line_ending = Document::from_text(text).line_ending();
    let mut after = text.to_string();
    if !text.ends_with('\n') {
        after.push_str(line_ending);
    }
    after.push_str(line_ending);
    after.push_str(&section_text(&entry).replace('\n', line_ending));
    let number = entry.number;
    let mut expected = was;
    expected.entries.push(entry);
    expected.highest = number;
    if RulesFile::read(&after).as_ref() == Ok(&expected) {
        Ok((number, after))
    } else {
        Err(RuleRefusal::ReadBack(path.to_string()))
    }
}
