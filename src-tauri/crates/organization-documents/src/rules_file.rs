//! The jobs a person taught the AI (`docs/specs/2026-12-24-teach-the-ai-a-job.md`, "What is kept"):
//! `organization/rules/<job>.md`, one append-only file per job and the only copy. Every entry is
//! somebody's words; the first is the sentence the job was named with.
//!
//! The reader is strict: a section holding any line it does not know is reported whole as not
//! read, because half a rule can mean the opposite of the rule. An append changes no earlier byte
//! and is read back before it is accepted, so typed text never becomes a field or a heading.

use std::collections::{BTreeMap, BTreeSet};
use std::io;

use atlas_contract::{Count, wire};
use confined_files::{VaultRoot, folded_name};
use vault_document::Document;
use vault_document::nfc;

use crate::hand_write::{
    FileWrite, HAND_TITLE_MAX_CHARS, HandWrite, NAME_NUMBER_LIMIT, double_quoted, slug_of_title,
};
use crate::job_link::{is_work_path, work_line};
use crate::masking::{mask_own_words, without_hidden};
use crate::organization_document::OrganizationDocument;
use crate::shape::{Day, fact_name_key, visible_text};
use crate::source_text::composed_path;

/// The folder of the rules files. The organization reader skips it.
pub const RULES_DIR: &str = "organization/rules";
/// The `type:` of a rules file.
const RULES_TYPE: &str = "rules";
/// The file name of a job whose name has no letter or digit.
const UNNAMED_JOB: &str = "job";
/// The most names read from the folder; a person has tens of jobs.
const RULES_NAMES_MAX: usize = 10_000;

/// The key of a rules file's head that names the work document the job is.
pub(crate) const WORK: &str = "work";

const QUESTION: &str = "question";
const DECIDED_BY: &str = "decided by";
const TYPED_BY: &str = "typed by";
const DAY: &str = "day";
const REPLACES: &str = "replaces";
const REPLACES_LINE: &str = "- replaces: ";
const FIELDS: [&str; 5] = [QUESTION, DECIDED_BY, TYPED_BY, DAY, REPLACES];

/// Whether the vault path `path` names a rules file: `organization/rules/<name>.md`, one segment,
/// the name not starting with `_` (the folder's furniture) or `.`.
pub(crate) fn is_rules_path(path: &str) -> bool {
    path.strip_suffix(".md")
        .and_then(|slug| slug.strip_prefix(RULES_DIR))
        .and_then(|rest| rest.strip_prefix('/'))
        .is_some_and(|name| {
            !name.is_empty() && !name.contains(['/', '\\']) && !name.starts_with(['_', '.'])
        })
}

/// Whether the vault path `path` lies in the folder of the rules files, in any letter case: only a
/// person's press writes there, whatever the file is named.
pub fn is_among_the_rules(path: &str) -> bool {
    folded_name(path)
        .strip_prefix(RULES_DIR)
        .is_some_and(|rest| rest.starts_with('/'))
}

/// Whether the note at `slug` is a taught job, by the `type:` and `title:` its frontmatter gives: what
/// a count of jobs needs, with no text read.
pub fn is_taught_job(slug: &str, note_type: Option<&str>, title: Option<&str>) -> bool {
    is_rules_path(&format!("{slug}.md"))
        && note_type == Some(RULES_TYPE)
        && title.is_some_and(|title| !visible_text(title).is_empty())
}

/// One entry of a job's file.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JobEntry {
    pub number: u32,
    /// What it is about, in a few words: the blank it settles, or the job's name for the sentence
    /// the job was named with.
    pub about: String,
    pub question: Option<String>,
    pub words: String,
    pub decided_by: String,
    pub typed_by: String,
    /// `YYYY-MM-DD`.
    pub day: String,
    /// The earlier entry this one retires.
    pub replaces: Option<u32>,
    /// The sentence the job was named with: the first entry, or a correction of it.
    pub is_job_sentence: bool,
}

/// Why a section is not read.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotReadReason {
    /// Text above the first section, other than the file's own heading.
    OutsideSection,
    /// The heading is not `<number>. <about>`.
    NoNumber,
    /// An earlier section has the same number; that one still counts.
    NumberUsedTwice,
    /// A line that is neither a quoted word, a known field nor empty.
    UnknownLine,
    FieldTwice,
    FieldMissing,
    /// Nothing is quoted.
    NoWords,
    Day,
    /// `replaces:` names no earlier section.
    Replaces,
}

/// A part of a job's file that is kept in it and counts as no rule.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotRead {
    /// The line of the file it starts on, from 1.
    pub line: Count,
    /// Its lines as they are.
    pub text: String,
    pub reason: NotReadReason,
}

/// Why a whole file is not read as a job.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JobFileProblem {
    /// Its text or its frontmatter cannot be read.
    Unreadable,
    /// Its `type:` is not `rules`.
    NotRules,
    NoTitle,
}

/// A job's file, read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RulesFile {
    /// The job's name.
    pub title: String,
    /// The work document of the folder a person says this job is, as its head's `work:` names it:
    /// a path without `.md`, composed. Nothing says the document is there ([`crate::FolderWorks`]).
    pub work: Option<String>,
    pub entries: Vec<JobEntry>,
    pub not_read: Vec<NotRead>,
    /// The entries a section that is not read replaces: what they said was withdrawn, though what
    /// stands in their place cannot be told.
    retired_unread: BTreeSet<u32>,
    /// The highest number any section carries, read or not.
    highest: u32,
}

impl RulesFile {
    /// A job nothing is kept of yet, as its file would say it: the sentence is its one entry.
    pub fn of_sentence(name: &str, sentence: &str) -> Result<Self, KeepRefusal> {
        let title = name_of(name).ok_or(KeepRefusal::Name)?;
        let words = words_to_keep(sentence).ok_or(KeepRefusal::Sentence)?;
        Ok(Self {
            entries: vec![JobEntry {
                number: 1,
                about: title.clone(),
                question: None,
                words,
                decided_by: String::new(),
                typed_by: String::new(),
                day: String::new(),
                replaces: None,
                is_job_sentence: true,
            }],
            title,
            work: None,
            not_read: Vec::new(),
            retired_unread: BTreeSet::new(),
            highest: 1,
        })
    }

    /// Reads a rules file. Linear in its length but for the ordered set of numbers. One that Git
    /// left with both sides of a merge is not read: which of them counts is not decided yet.
    pub fn read(text: &str) -> Result<Self, JobFileProblem> {
        let is_side = |line: &str| line.starts_with("<<<<<<< ") || line.starts_with(">>>>>>> ");
        if text.lines().any(is_side) {
            return Err(JobFileProblem::Unreadable);
        }
        let frontmatter =
            OrganizationDocument::read(text).map_err(|_| JobFileProblem::Unreadable)?;
        if frontmatter.text("type") != Some(RULES_TYPE) {
            return Err(JobFileProblem::NotRules);
        }
        let title = visible_text(frontmatter.text("title").unwrap_or_default());
        if title.is_empty() {
            return Err(JobFileProblem::NoTitle);
        }
        let mut file = Self {
            title,
            work: frontmatter
                .text(WORK)
                .map(|work| composed_path(work.trim()).into_owned())
                .filter(|work| !work.is_empty()),
            entries: Vec::new(),
            not_read: Vec::new(),
            retired_unread: BTreeSet::new(),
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
                    line: line_count(first_line + at),
                    text: line.trim_end().to_string(),
                    reason: NotReadReason::OutsideSection,
                });
            }
        }
        let mut seen = BTreeSet::new();
        for (line, heading, lines) in sections {
            let numbered = heading
                .split_once(". ")
                .and_then(|(number, about)| Some((written_number(number)?, about.trim())));
            let read = match numbered {
                None => Err(NotReadReason::NoNumber),
                Some((number, _)) if seen.contains(&number) => Err(NotReadReason::NumberUsedTwice),
                Some((number, about)) => read_section(number, about, &lines, &seen),
            }
            .map(|entry| self.told_as_sentence(entry));
            if read.is_err() {
                let replaced =
                    |line: &&str| written_number(line.strip_prefix(REPLACES_LINE)?.trim());
                let above = |number: &u32| seen.contains(number);
                self.retired_unread
                    .extend(lines.iter().filter_map(replaced).filter(above));
            }
            // A number counts as used even when the rest of its section is not read.
            seen.extend(numbered.map(|(number, _)| number));
            match read {
                Ok(entry) => self.entries.push(entry),
                Err(reason) => self.not_read.push(NotRead {
                    line: line_count(line),
                    text: format!("## {heading}\n{}", lines.join("\n"))
                        .trim_end()
                        .to_string(),
                    reason,
                }),
            }
        }
        self.highest = seen.last().copied().unwrap_or_default();
    }

    /// `entry`, the next of the file, told whether it is the job's sentence.
    fn told_as_sentence(&self, entry: JobEntry) -> JobEntry {
        let corrects_it = |replaced| {
            let of_it = |held: &JobEntry| held.number == replaced && held.is_job_sentence;
            self.entries.iter().any(of_it)
        };
        JobEntry {
            is_job_sentence: entry.number == 1 || entry.replaces.is_some_and(corrects_it),
            ..entry
        }
    }

    /// Every standing entry and who decided it, for the clipboard, under the reader's own names for
    /// the lines. Who typed an entry stays in the file.
    pub fn copy_text(&self, names: &CopyNames<'_>) -> String {
        let sections: Vec<String> = self
            .standing()
            .map(|entry| {
                let lines = [
                    (names.question, entry.question.as_deref()),
                    (names.decided_by, Some(&*entry.decided_by)),
                    (names.day, Some(&*entry.day)),
                ];
                section_text(entry, &lines)
            })
            .collect();
        // It goes to another AI, which would read what the person cannot see.
        without_hidden(&format!("# {}\n\n{}", self.title, sections.join("\n")))
    }

    /// The entries no later section replaces, in file order. Two that differ both stand.
    pub fn standing(&self) -> impl Iterator<Item = &JobEntry> {
        let retired: BTreeSet<u32> = self
            .entries
            .iter()
            .filter_map(|entry| entry.replaces)
            .chain(self.retired_unread.iter().copied())
            .collect();
        self.entries
            .iter()
            .filter(move |entry| !retired.contains(&entry.number))
    }
}

fn line_count(line: usize) -> Count {
    Count::of(u64::try_from(line).unwrap_or(u64::MAX))
}

/// `text` as a number written the one way Atlas writes it: no sign, no leading zero.
fn written_number(text: &str) -> Option<u32> {
    let number: u32 = text.parse().ok()?;
    (number.to_string() == text).then_some(number)
}

/// The section `number`, under the numbers of the sections `above` it.
fn read_section(
    number: u32,
    about: &str,
    lines: &[&str],
    above: &BTreeSet<u32>,
) -> Result<JobEntry, NotReadReason> {
    let SectionLines { words, fields } = SectionLines::read(lines)?;
    let field = |name: &str| fields.get(name).cloned();
    let needed = |name: &str| field(name).ok_or(NotReadReason::FieldMissing);
    let replaces = match fields.get(REPLACES) {
        None => None,
        Some(replaced) => Some(
            written_number(replaced)
                .filter(|replaced| above.contains(replaced))
                .ok_or(NotReadReason::Replaces)?,
        ),
    };
    Ok(JobEntry {
        number,
        about: visible_text(about),
        question: field(QUESTION),
        words: words.ok_or(NotReadReason::NoWords)?,
        decided_by: needed(DECIDED_BY)?,
        typed_by: needed(TYPED_BY)?,
        day: Day::parse(&needed(DAY)?)
            .ok_or(NotReadReason::Day)?
            .as_str()
            .to_string(),
        replaces,
        is_job_sentence: false,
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

/// What the lines under an entry are called in a copy.
#[derive(Debug, Clone, Copy)]
pub struct CopyNames<'a> {
    pub question: &'a str,
    pub decided_by: &'a str,
    pub day: &'a str,
}

/// The heading and words of `entry`, then each of `lines` that has a value.
fn section_text(entry: &JobEntry, lines: &[(&str, Option<&str>)]) -> String {
    let mut text = format!("## {}. {}\n\n", entry.number, entry.about);
    for line in entry.words.lines() {
        text.push_str(if line.is_empty() { ">" } else { "> " });
        text.push_str(line);
        text.push('\n');
    }
    text.push('\n');
    for (name, value) in lines {
        if let Some(value) = value {
            text.push_str(&format!("- {name}: {value}\n"));
        }
    }
    text
}

/// A job's file and its place.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RulesDocument {
    pub path: String,
    pub text: String,
    pub file: RulesFile,
}

impl RulesDocument {
    /// Its path, its name, its text and what is to be `written` in its place.
    fn with(&self, written: (u32, String)) -> (String, String, Option<String>, (u32, String)) {
        let name = self.file.title.clone();
        (self.path.clone(), name, Some(self.text.clone()), written)
    }
}

/// Every job of a folder, in path order.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct RulesFolder {
    pub documents: Vec<RulesDocument>,
    /// The path of each file that is not read, and why.
    pub not_read: Vec<(String, JobFileProblem)>,
}

impl RulesFolder {
    /// `files`: each path with its text, `None` when it cannot be read as text.
    pub fn of(files: impl IntoIterator<Item = (String, Option<String>)>) -> Self {
        let mut folder = Self::default();
        for (path, text) in files {
            let read = text
                .ok_or(JobFileProblem::Unreadable)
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

    /// The job at `path`.
    pub fn document(&self, path: &str) -> Result<&RulesDocument, KeepRefusal> {
        let composed = composed_path(path);
        let is_path = |held: &str| composed_path(held) == composed;
        match self.documents.iter().find(|held| is_path(&held.path)) {
            Some(held) => Ok(held),
            None if self.not_read.iter().any(|(held, _)| is_path(held)) => {
                Err(KeepRefusal::NotReadable)
            }
            None => Err(KeepRefusal::NoJob),
        }
    }

    /// The jobs of `root`; none when the folder is not there.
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
}

fn read_text(root: &VaultRoot, path: &str) -> Option<String> {
    let slug = path.strip_suffix(".md").unwrap_or(path);
    let snapshot = root.read_path(slug).ok()?.read_snapshot().ok()??;
    String::from_utf8(snapshot.bytes).ok()
}

/// What a person says about a job, in their words.
#[derive(Debug, Clone, Copy)]
pub struct SaidWords<'a> {
    /// The name of the blank it settles, or what it corrects.
    pub about: &'a str,
    pub question: Option<&'a str>,
    pub words: &'a str,
}

/// What is to be kept, and of which job.
#[derive(Debug, Clone, Copy)]
pub enum ToKeep<'a> {
    /// A job nothing is kept of yet: its sentence, and the first answer about it when one was given.
    NewJob {
        name: &'a str,
        sentence: &'a str,
        answer: Option<SaidWords<'a>>,
        /// The path of the work document it was begun from. One that cannot name a work is left out:
        /// a person's answer is never refused for it.
        work: Option<&'a str>,
    },
    /// One more answer about the job at `path`.
    Rule {
        path: &'a str,
        answer: SaidWords<'a>,
    },
    /// New words for the standing entry `replaces` of the job at `path`, about the same thing.
    /// `replaced_words` are that entry's own, as the person saw them: a number alone can be another
    /// rule's by now.
    Correction {
        path: &'a str,
        replaces: u32,
        replaced_words: &'a str,
        words: &'a str,
    },
}

/// Who stands behind an entry, and since when.
#[derive(Debug, Clone, Copy)]
pub struct Signature<'a> {
    pub decided_by: &'a str,
    pub typed_by: &'a str,
    pub today: &'a Day,
}

/// Why an answer was not kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeepRefusal {
    /// The job's name is empty or longer than [`HAND_TITLE_MAX_CHARS`].
    Name,
    /// The job's sentence has no words.
    Sentence,
    /// What the answer is about is empty, too long, or holds the `[[` or `]]` that marks a blank.
    About,
    /// The answer has no words.
    Words,
    DecidedBy,
    TypedBy,
    /// The entry to retire does not stand in the job's file, or says something else there.
    Replaces,
    /// No file is at the job's path.
    NoJob,
    /// The job's file cannot be read as one.
    NotReadable,
    /// Every numbered name up to [`NAME_NUMBER_LIMIT`] is taken, or the file's last number is used.
    NoFreeName,
    /// The file would not read back as it was with this one answer more.
    ReadBack,
}

impl KeepRefusal {
    pub fn code(self) -> &'static str {
        match self {
            Self::Name => "name",
            Self::Sentence => "sentence",
            Self::About => "about",
            Self::Words => "words",
            Self::DecidedBy => "decided-by",
            Self::TypedBy => "typed-by",
            Self::Replaces => "replaces",
            Self::NoJob => "no-job",
            Self::NotReadable => "not-readable",
            Self::NoFreeName => "no-free-name",
            Self::ReadBack => "read-back",
        }
    }
}

/// An answer ready to be written; its write's receipt is what Undo takes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeptAnswer {
    pub path: String,
    /// The job's name as its file has it: numbered when another job already had the name asked for.
    pub name: String,
    pub number: u32,
    pub write: HandWrite,
}

/// Keeps a person's words in their job's file, which a new job gets with its sentence as the first
/// entry. Identity and card numbers are masked in every typed text
/// ([`mask_own_words`]); a phone or account number a shop teaches stays. `taken` says whether anything on disk already has a path.
pub fn keep_answer(
    folder: &RulesFolder,
    keep: &ToKeep<'_>,
    signature: &Signature<'_>,
    taken: impl Fn(&str) -> bool,
) -> Result<KeptAnswer, KeepRefusal> {
    let (path, name, before, (number, after)) = match keep {
        ToKeep::Rule { path, answer } => {
            let held = folder.document(path)?;
            let written = append(&held.text, answer, None, signature)?;
            held.with(written)
        }
        ToKeep::Correction {
            path,
            replaces,
            replaced_words,
            words,
        } => {
            let held = folder.document(path)?;
            let retired = held
                .file
                .standing()
                .find(|entry| entry.number == *replaces && entry.words == *replaced_words)
                .ok_or(KeepRefusal::Replaces)?;
            let answer = SaidWords {
                about: &retired.about,
                question: retired.question.as_deref(),
                words,
            };
            held.with(append(&held.text, &answer, Some(*replaces), signature)?)
        }
        ToKeep::NewJob {
            name,
            sentence,
            answer,
            work,
        } => {
            let name = free_title(folder, &name_of(name).ok_or(KeepRefusal::Name)?)?;
            let path = free_path(folder, &name, taken)?;
            let first = SaidWords {
                about: &name,
                question: None,
                words: sentence,
            };
            // With an answer beside it, `decided_by` is said of the answer: whoever typed the job
            // said the job.
            let said_by = answer
                .as_ref()
                .map_or(signature.decided_by, |_| signature.typed_by);
            let by_typist = Signature {
                decided_by: said_by,
                ..*signature
            };
            let begun = append(&empty_file(&name, *work), &first, None, &by_typist);
            let mut written = begun.map_err(|refusal| match refusal {
                KeepRefusal::Words => KeepRefusal::Sentence,
                KeepRefusal::About => KeepRefusal::Name,
                other => other,
            })?;
            if let Some(answer) = answer {
                written = append(&written.1, answer, None, signature)?;
            }
            (path, name, None, written)
        }
    };
    Ok(KeptAnswer {
        number,
        name,
        write: HandWrite {
            files: vec![FileWrite {
                path: path.clone(),
                before,
                after: Some(after),
            }],
        },
        path,
    })
}

/// A job's file as it reads under another name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenamedJob {
    /// The new name as the file has it.
    pub name: String,
    pub before: String,
    pub after: String,
}

/// Why a job does not get another name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RenameRefusal {
    /// It is empty, longer than [`HAND_TITLE_MAX_CHARS`], or marks a blank.
    Name,
    /// Another job of the folder has it.
    NameTaken,
    /// The file writes its title in a way that does not read back under another name.
    TitleShape,
}

/// The file `held` of a job under the name a person typed: its `title:` and, when it says the
/// old name, its first heading. The file keeps its place, and no entry changes: each says what was
/// said on its day. A name another job has is refused, not numbered: the person chose it.
pub fn rename_job(
    folder: &RulesFolder,
    held: &RulesDocument,
    typed: &str,
) -> Result<RenamedJob, RenameRefusal> {
    let name = name_of(typed)
        .filter(|name| !marks_a_blank(name))
        .ok_or(RenameRefusal::Name)?;
    let is_taken = folder.documents.iter().any(|other| {
        other.path != held.path && fact_name_key(&other.file.title) == fact_name_key(&name)
    });
    if is_taken {
        return Err(RenameRefusal::NameTaken);
    }
    let before = held.text.clone();
    let after = if name == held.file.title {
        before.clone()
    } else {
        under_name(&held.text, &held.file.title, &name).ok_or(RenameRefusal::TitleShape)?
    };
    let expected = RulesFile {
        title: name.clone(),
        ..held.file.clone()
    };
    if RulesFile::read(&after).as_ref() != Ok(&expected) {
        return Err(RenameRefusal::TitleShape);
    }
    Ok(RenamedJob {
        name,
        before,
        after,
    })
}

/// `text` with `name` where its title and its first heading say `old`; `None` without a title.
fn under_name(text: &str, old: &str, name: &str) -> Option<String> {
    let document = Document::from_text(text);
    let line_ending = document.line_ending();
    let title = format!("title: {}{line_ending}", double_quoted(name));
    let titled = document.with_range_replaced(document.value_range("title")?, &title)?;
    let titled = Document::from_text(&titled);
    let mut at = titled.body_range().start;
    let body = titled.raw().get(at..)?;
    for line in body.split_inclusive('\n') {
        let shown = line.trim_end_matches(['\n', '\r']);
        if let Some(heading) = shown.strip_prefix("# ") {
            if visible_text(heading) == old {
                return titled.with_range_replaced(at..at + shown.len(), &format!("# {name}"));
            }
            break;
        }
        if shown.starts_with("## ") {
            break;
        }
        at += line.len();
    }
    Some(titled.raw().to_string())
}

/// Whether `text` holds a mark a blank of a result is written with.
fn marks_a_blank(text: &str) -> bool {
    text.contains("[[") || text.contains("]]")
}

/// A typed name on one line, masked; `None` when it is empty or too long.
fn name_of(typed: &str) -> Option<String> {
    let name = mask_own_words(&visible_text(typed));
    (1..=HAND_TITLE_MAX_CHARS)
        .contains(&name.chars().count())
        .then_some(name)
}

fn empty_file(name: &str, work: Option<&str>) -> String {
    let work = work
        .filter(|work| is_work_path(work))
        .map(work_line)
        .map_or_else(String::new, |line| format!("{line}\n"));
    format!(
        "---\ntype: {RULES_TYPE}\ntitle: {}\n{work}---\n\n# {name}\n",
        double_quoted(name)
    )
}

/// `name`, or its first numbered form no job of the folder has: an agent names a job, so two can
/// come with one name, and neither may swallow the other's rules.
fn free_title(folder: &RulesFolder, name: &str) -> Result<String, KeepRefusal> {
    let used: BTreeSet<String> = folder
        .documents
        .iter()
        .map(|document| fact_name_key(&document.file.title))
        .collect();
    std::iter::once(name.to_string())
        .chain((2..=NAME_NUMBER_LIMIT).map(|number| format!("{name} {number}")))
        .find(|title| !used.contains(&fact_name_key(title)))
        .ok_or(KeepRefusal::NoFreeName)
}

/// The path of a new job's file. Two names can make one slug (`3%` and `3`), so a slug another file
/// has takes a number.
fn free_path(
    folder: &RulesFolder,
    name: &str,
    taken: impl Fn(&str) -> bool,
) -> Result<String, KeepRefusal> {
    let base = slug_of_title(name).unwrap_or_else(|| UNNAMED_JOB.to_string());
    let used = |path: &str| {
        let is_path = |held: &str| *composed_path(held) == *path;
        taken(path)
            || folder.documents.iter().any(|held| is_path(&held.path))
            || folder.not_read.iter().any(|(held, _)| is_path(held))
    };
    std::iter::once(format!("{RULES_DIR}/{base}.md"))
        .chain((2..=NAME_NUMBER_LIMIT).map(|number| format!("{RULES_DIR}/{base}-{number}.md")))
        .find(|path| !used(path))
        .ok_or(KeepRefusal::NoFreeName)
}

/// The person's words with every kind of line break one `\n`, composed (NFC), without control
/// characters, spaces at a line's end, or empty lines around them.
fn words_of(typed: &str) -> String {
    let composed = nfc(typed);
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

/// [`words_of`] what was typed, masked; `None` when it says nothing.
fn words_to_keep(typed: &str) -> Option<String> {
    Some(mask_own_words(&words_of(typed))).filter(|words| !visible_text(words).is_empty())
}

/// `text` with `said` as an entry after it, and that entry's number. Every byte of `text` stays,
/// and the result is read back.
fn append(
    text: &str,
    said: &SaidWords<'_>,
    replaces: Option<u32>,
    signature: &Signature<'_>,
) -> Result<(u32, String), KeepRefusal> {
    let was = RulesFile::read(text).map_err(|_| KeepRefusal::NotReadable)?;
    let line_of =
        |typed: &str| Some(mask_own_words(&visible_text(typed))).filter(|typed| !typed.is_empty());
    let entry = JobEntry {
        number: was.highest.checked_add(1).ok_or(KeepRefusal::NoFreeName)?,
        about: name_of(said.about)
            .filter(|name| !marks_a_blank(name))
            .ok_or(KeepRefusal::About)?,
        question: said.question.and_then(line_of),
        words: words_to_keep(said.words).ok_or(KeepRefusal::Words)?,
        decided_by: line_of(signature.decided_by).ok_or(KeepRefusal::DecidedBy)?,
        typed_by: line_of(signature.typed_by).ok_or(KeepRefusal::TypedBy)?,
        day: signature.today.as_str().to_string(),
        replaces,
        is_job_sentence: false,
    };
    let entry = was.told_as_sentence(entry);
    let line_ending = Document::from_text(text).line_ending();
    let mut after = text.to_string();
    if !text.ends_with('\n') {
        after.push_str(line_ending);
    }
    after.push_str(line_ending);
    let fields = [
        (QUESTION, entry.question.as_deref()),
        (DECIDED_BY, Some(&*entry.decided_by)),
        (TYPED_BY, Some(&*entry.typed_by)),
        (DAY, Some(&*entry.day)),
    ];
    let mut section = section_text(&entry, &fields);
    if let Some(replaced) = entry.replaces {
        section.push_str(&format!("{REPLACES_LINE}{replaced}\n"));
    }
    after.push_str(&section.replace('\n', line_ending));
    let number = entry.number;
    let mut expected = was;
    expected.entries.push(entry);
    expected.highest = number;
    if RulesFile::read(&after).as_ref() == Ok(&expected) {
        Ok((number, after))
    } else {
        Err(KeepRefusal::ReadBack)
    }
}
