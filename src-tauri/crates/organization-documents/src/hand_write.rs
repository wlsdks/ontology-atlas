//! What a person makes by hand on the organization map: a new document, and a relation from one
//! document to another resting on one sentence they type; and on the Measures tab, a value of a
//! goal's measure resting on one sentence the same way. The sentence becomes a dated note under
//! `sources/notes/` that the claim quotes and the read log names, so a hand-made claim has a
//! source and a checked quote like any other, and it passes the same judge an agent's write
//! passes. Every rule here is text in, text or a refusal out; the caller reads and writes.
//!
//! A write is a list of [`FileWrite`]s made from one read. Its [`HandReceipt`] names each file it
//! created or changed and the version it left there; [`undo_hand_write`] takes the write back
//! only while every one of those files is still that version.

use std::collections::{BTreeSet, HashMap};

use icu_normalizer::ComposingNormalizerBorrowed;
use serde::{Deserialize, Serialize};

use crate::document_judgement::Problem;
use crate::folder_read::{FolderRead, ReadDocument};
use crate::measures::organization_measures;
use crate::organization_document::{ClaimsField, OrganizationDocument};
use crate::read_log::{append_read_entry, READ_LOG_PATH};
use crate::shape::{
    fact_name_key, is_date, plain_number, positive_whole_number, type_of_document_slug,
    visible_text, AnswerKind, Basis, DocumentType, MeasureWord, FACT_NAME_MAX_CHARS,
    FACT_NAME_MIN_CHARS, JUDGED, ORGANIZATION_DIR, QUOTE_MAX_CHARS, QUOTE_MIN_CHARS, RELATIONS,
    SAMPLE,
};
use crate::source_text::{squash, SourceText};
use crate::write_judgement::{judge_write, CurrentFile};

/// The folder a typed note lands in, one file per note.
pub const NOTES_DIR: &str = "sources/notes";
/// Numbers tried for a note's or a document's name before the write is refused: a day with this
/// many notes is a folder problem. The screen's own note helper stops at the same number.
pub const NAME_NUMBER_LIMIT: usize = 1000;
/// The longest title a person types, in visible characters.
pub const HAND_TITLE_MAX_CHARS: usize = 120;
/// The longest slug made from a title's words, in characters; it is cut at a word. A path is
/// counted in characters on Windows, and sixty of any script stay inside a file name's bytes.
const SLUG_MAX_CHARS: usize = 60;
/// Who the read log says read a typed note.
pub const HAND_WRITER: &str = "person";
/// What separates the date from the speaker's role title on a note's first line.
const NOTE_HEADING_SEPARATOR: &str = " \u{00B7} ";

/// Why a hand write was not made. [`Self::code`] is stable; the screen turns it into one sentence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HandRefusal {
    /// Not one of the seven types.
    Type(String),
    /// Empty, or longer than [`HAND_TITLE_MAX_CHARS`].
    Title(String),
    /// A document of the same type already carries this title: its slug.
    TitleTaken(String),
    /// Not `said` or `seen`.
    Basis(String),
    /// `written` is paper the organization wrote; a person records what they were told or saw.
    WrittenByHand,
    /// `said` without a speaker, a speaker that is not a role of the folder, or a speaker on `seen`.
    Speaker(String),
    /// Not a date, or after today.
    When(String),
    /// Empty, with a line break, or a length a quote cannot have: why.
    Sentence(String),
    /// `from` or `to` is not a readable document of the folder: the slug.
    NotADocument(String),
    /// Not a relation a document of `from`'s type may say of `to`'s type.
    Relation(String),
    /// `from` and `to` are one document.
    Same,
    /// What the write judge finds in the resulting document, with its own codes.
    Judged(Vec<Problem>),
    /// The document's `claims` are written in a way a claim cannot be appended to.
    ClaimsLayout(String),
    /// Every numbered name up to [`NAME_NUMBER_LIMIT`] is taken.
    NoFreeName(String),
    /// A receipt names a file no hand write makes.
    Receipt(String),
    /// A file of the receipt is no longer the version the write left: its path.
    ChangedSince(String),
    /// A document the write created is the `to` or `by` of another document's claim: that
    /// document's slug. Removing it would leave the claim pointing at nothing.
    UndoLinked(String),
    /// A reading's document is readable but not a goal: its slug. A measure belongs to a goal.
    NotAGoal(String),
    /// A measure's name shorter or longer than a fact's name may be: why.
    MeasureName(String),
    /// A reading's value that is not a plain number: the value as typed.
    NotANumber(String),
    /// A reading's number of cases that is not a positive whole number: as typed.
    Sample(String),
    /// A target's name that is no measure of the goal: as typed.
    NotAMeasure(String),
    /// The measure already has a standing target: its name. Changing a target is not a hand write.
    HasTarget(String),
    /// Not `at_most` or `at_least`: as given.
    Bound(String),
    /// A target's judged day that is not a date: as typed.
    JudgedDay(String),
}

impl HandRefusal {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Type(_) => "type",
            Self::Title(_) => "title",
            Self::TitleTaken(_) => "title-taken",
            Self::Basis(_) => "basis",
            Self::WrittenByHand => "written-by-hand",
            Self::Speaker(_) => "speaker",
            Self::When(_) => "when",
            Self::Sentence(_) => "sentence",
            Self::NotADocument(_) => "not-a-document",
            Self::Relation(_) => "relation",
            Self::Same => "same",
            Self::Judged(_) => "judged",
            Self::ClaimsLayout(_) => "claims-layout",
            Self::NoFreeName(_) => "no-free-name",
            Self::Receipt(_) => "receipt",
            Self::ChangedSince(_) => "changed-since",
            Self::UndoLinked(_) => "undo-linked",
            Self::NotAGoal(_) => "not-a-goal",
            Self::MeasureName(_) => "measure-name",
            Self::NotANumber(_) => "not-a-number",
            Self::Sample(_) => "sample",
            Self::NotAMeasure(_) => "not-a-measure",
            Self::HasTarget(_) => "has-target",
            Self::Bound(_) => "bound",
            Self::JudgedDay(_) => "judged-day",
        }
    }

    /// The machine fact behind the code: a slug, a path, a value, or the judge's codes.
    pub fn detail(&self) -> String {
        match self {
            Self::WrittenByHand | Self::Same => String::new(),
            Self::Judged(problems) => problems
                .iter()
                .map(|problem| format!("{} {}", problem.code, problem.location))
                .collect::<Vec<_>>()
                .join("; "),
            Self::Type(detail)
            | Self::Title(detail)
            | Self::TitleTaken(detail)
            | Self::Basis(detail)
            | Self::Speaker(detail)
            | Self::When(detail)
            | Self::Sentence(detail)
            | Self::NotADocument(detail)
            | Self::Relation(detail)
            | Self::ClaimsLayout(detail)
            | Self::NoFreeName(detail)
            | Self::Receipt(detail)
            | Self::ChangedSince(detail)
            | Self::UndoLinked(detail)
            | Self::NotAGoal(detail)
            | Self::MeasureName(detail)
            | Self::NotANumber(detail)
            | Self::Sample(detail)
            | Self::NotAMeasure(detail)
            | Self::HasTarget(detail)
            | Self::Bound(detail)
            | Self::JudgedDay(detail) => detail.clone(),
        }
    }
}

/// One file of a write: its folder path, what was there (`None`: nothing) and what the write
/// leaves (`None`: nothing, the file is removed).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileWrite {
    pub path: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

/// The files of one hand write, in the order they are written.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct HandWrite {
    pub files: Vec<FileWrite>,
}

/// A file a write created and the version it left.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedFile {
    pub path: String,
    pub version: String,
}

/// A file a write changed: the version it left, and the one stretch it changed: at byte `at` it
/// wrote `written` where `replaced` was.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedFile {
    pub path: String,
    pub version: String,
    pub at: usize,
    pub written: String,
    pub replaced: String,
}

/// What a hand write did, which its Undo hands back.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandReceipt {
    pub created: Vec<CreatedFile>,
    pub changed: Vec<ChangedFile>,
}

/// What identifies a version of a file: its length and a 64-bit FNV-1a hash of its bytes, so an
/// outside edit of any byte is seen without the receipt carrying the whole file.
pub fn version_of(text: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{}-{hash:016x}", text.len())
}

impl HandWrite {
    /// The receipt of this write once every file of it is written.
    pub fn receipt(&self) -> HandReceipt {
        let mut receipt = HandReceipt::default();
        for file in &self.files {
            match (&file.before, &file.after) {
                (None, Some(after)) => receipt.created.push(CreatedFile {
                    path: file.path.clone(),
                    version: version_of(after),
                }),
                (Some(before), Some(after)) => {
                    let (at, replaced, written) = changed_stretch(before, after);
                    receipt.changed.push(ChangedFile {
                        path: file.path.clone(),
                        version: version_of(after),
                        at,
                        written: written.to_string(),
                        replaced: replaced.to_string(),
                    });
                }
                _ => {}
            }
        }
        receipt
    }
}

/// The one stretch where `before` and `after` differ: its byte place, what `before` had there and
/// what `after` has. Linear in the texts.
fn changed_stretch<'a>(before: &'a str, after: &'a str) -> (usize, &'a str, &'a str) {
    let mut prefix = before
        .bytes()
        .zip(after.bytes())
        .take_while(|(left, right)| left == right)
        .count();
    while !before.is_char_boundary(prefix) || !after.is_char_boundary(prefix) {
        prefix -= 1;
    }
    let room = before.len().min(after.len()) - prefix;
    let mut suffix = before
        .bytes()
        .rev()
        .zip(after.bytes().rev())
        .take(room)
        .take_while(|(left, right)| left == right)
        .count();
    while !before.is_char_boundary(before.len() - suffix)
        || !after.is_char_boundary(after.len() - suffix)
    {
        suffix -= 1;
    }
    (
        prefix,
        &before[prefix..before.len() - suffix],
        &after[prefix..after.len() - suffix],
    )
}

/// A new document's folder path, and the write that creates it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewDocument {
    pub slug: String,
    pub write: HandWrite,
}

/// The slug a title makes: its words in whatever script they are written, composed (NFC),
/// lowercased and joined by hyphens, cut at a word within [`SLUG_MAX_CHARS`]; `None` when the title
/// has no letter or digit. The file is then named for what it is in the language it was typed in.
fn slug_of_title(title: &str) -> Option<String> {
    let composed = ComposingNormalizerBorrowed::new_nfc()
        .normalize(&title.to_lowercase())
        .into_owned();
    let mut slug = String::new();
    let mut length = 0;
    for word in composed
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| !word.is_empty())
    {
        let word_length = word.chars().count();
        if slug.is_empty() {
            slug = word.chars().take(SLUG_MAX_CHARS).collect();
            length = word_length.min(SLUG_MAX_CHARS);
        } else if length + 1 + word_length <= SLUG_MAX_CHARS {
            slug.push('-');
            slug.push_str(word);
            length += 1 + word_length;
        } else {
            break;
        }
    }
    (!slug.is_empty()).then_some(slug)
}

/// `text` as a YAML double-quoted scalar: every character a reader could take for something else,
/// or that nobody sees, escaped.
fn double_quoted(text: &str) -> String {
    let mut quoted = String::with_capacity(text.len() + 2);
    quoted.push('"');
    for character in text.chars() {
        match character {
            '"' => quoted.push_str("\\\""),
            '\\' => quoted.push_str("\\\\"),
            '\t' => quoted.push_str("\\t"),
            // A character `visible_text` keeps as itself is seen and breaks no line; any other
            // white space (a line or paragraph separator) and every control or format character
            // is escaped.
            shown
                if shown == ' '
                    || visible_text(shown.encode_utf8(&mut [0; 4])).starts_with(shown) =>
            {
                quoted.push(shown);
            }
            hidden if u32::from(hidden) <= 0xFFFF => {
                quoted.push_str(&format!("\\u{:04X}", u32::from(hidden)));
            }
            hidden => quoted.push_str(&format!("\\U{:08X}", u32::from(hidden))),
        }
    }
    quoted.push('"');
    quoted
}

/// A slug or a path as a YAML scalar: plain when it is only the characters slugs are made of.
fn plain_or_quoted(text: &str) -> String {
    let plain = !text.is_empty()
        && text
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || "/_.-".contains(character));
    if plain {
        text.to_string()
    } else {
        double_quoted(text)
    }
}

/// Judges writing `text` at `path` over `current`, refusing on anything the judge refuses or sets
/// aside that `already` (the document's own problems before the write) did not have.
fn judged(
    folder: &FolderRead,
    path: &str,
    text: &str,
    current: CurrentFile<'_>,
    already: &[Problem],
    sources: HashMap<String, SourceText>,
) -> Result<(), HandRefusal> {
    let judgement = judge_write(path, text, current, folder, move |cited| {
        cited
            .into_iter()
            .map(|path| {
                let text = sources
                    .get(&path)
                    .cloned()
                    .unwrap_or_else(|| SourceText::Missing("not read for a hand write".into()));
                (path, text)
            })
            .collect()
    });
    let mut problems = judgement.refused;
    problems.extend(
        judgement
            .set_aside
            .into_iter()
            .filter(|problem| !already.contains(problem)),
    );
    if problems.is_empty() {
        Ok(())
    } else {
        Err(HandRefusal::Judged(problems))
    }
}

/// A new document of `kind` titled `title`, made on `today`. `taken` says whether a folder path is
/// already used by anything on disk. The slug is the title's ASCII words, else `<type>-<today>`,
/// with `-2`, `-3`, ... appended while the path is taken.
pub fn new_document(
    folder: &FolderRead,
    kind: &str,
    title: &str,
    today: &str,
    taken: impl Fn(&str) -> bool,
) -> Result<NewDocument, HandRefusal> {
    let kind = DocumentType::parse(kind).ok_or_else(|| HandRefusal::Type(kind.to_string()))?;
    if !is_date(today) {
        return Err(HandRefusal::When(today.to_string()));
    }
    let title = visible_text(title);
    let length = title.chars().count();
    if length == 0 {
        return Err(HandRefusal::Title("empty".into()));
    }
    if length > HAND_TITLE_MAX_CHARS {
        return Err(HandRefusal::Title(format!(
            "{length} characters, at most {HAND_TITLE_MAX_CHARS}"
        )));
    }
    let key = fact_name_key(&title);
    if let Some(holder) = folder.documents.iter().find(|read| {
        read.judgement.kind == Some(kind)
            && read
                .document
                .text("title")
                .is_some_and(|held| fact_name_key(held) == key)
    }) {
        return Err(HandRefusal::TitleTaken(holder.slug.clone()));
    }
    let base = slug_of_title(&title).unwrap_or_else(|| format!("{}-{today}", kind.name()));
    let used = |slug: &str| {
        taken(&format!("{slug}.md"))
            || folder.document(slug).is_some()
            || folder
                .unreadable
                .iter()
                .any(|problem| problem.location == slug)
    };
    let slug = (1..=NAME_NUMBER_LIMIT)
        .map(|number| match number {
            1 => format!("{ORGANIZATION_DIR}/{}/{base}", kind.folder()),
            _ => format!("{ORGANIZATION_DIR}/{}/{base}-{number}", kind.folder()),
        })
        .find(|slug| !used(slug))
        .ok_or_else(|| HandRefusal::NoFreeName(base.clone()))?;
    let quoted = double_quoted(&title);
    let text = format!(
        "---\ntype: {}\ntitle: {quoted}\nsummary: {quoted}\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n",
        kind.name()
    );
    let path = format!("{slug}.md");
    judged(
        folder,
        &path,
        &text,
        CurrentFile::Absent,
        &[],
        HashMap::new(),
    )?;
    Ok(NewDocument {
        slug,
        write: HandWrite {
            files: vec![FileWrite {
                path,
                before: None,
                after: Some(text),
            }],
        },
    })
}

/// The relations a document of `subject` may say of a document of `object`, in the table's order.
pub fn relation_choices(subject: DocumentType, object: DocumentType) -> Vec<&'static str> {
    RELATIONS
        .iter()
        .filter(|row| {
            row.subject == subject
                && matches!(row.answer, AnswerKind::Link(targets) if targets.contains(&object))
        })
        .map(|row| row.says)
        .collect()
}

/// What a person states by hand: `from` says `says` of `to`, as `basis` (`said` by the role `by`,
/// or `seen`) on `when`, in `sentence`, on `today`.
#[derive(Debug, Clone, Copy)]
pub struct RelationRequest<'a> {
    pub from: &'a str,
    pub says: &'a str,
    pub to: &'a str,
    pub basis: &'a str,
    pub by: Option<&'a str>,
    pub when: &'a str,
    pub sentence: &'a str,
    pub today: &'a str,
}

/// The note a relation rests on, and the write: the note created, `from`'s document with the
/// claim appended, and the read log with the note entered, in that order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewRelation {
    pub note: String,
    pub write: HandWrite,
}

/// The note path for the `number`th note of `date`, as the screen's note helper names it.
pub fn note_path(date: &str, number: usize) -> String {
    format!("{NOTES_DIR}/{date}-{number}.md")
}

/// Whether a sentence breaks a line.
fn has_line_break(text: &str) -> bool {
    text.contains([
        '\n', '\r', '\u{0B}', '\u{0C}', '\u{85}', '\u{2028}', '\u{2029}',
    ])
}

/// The sentence as it is saved and quoted, or why it cannot be a quote.
fn sentence_of(sentence: &str) -> Result<&str, HandRefusal> {
    let sentence = sentence.trim();
    if sentence.is_empty() {
        return Err(HandRefusal::Sentence("empty".into()));
    }
    if has_line_break(sentence) {
        return Err(HandRefusal::Sentence("line-break".into()));
    }
    let length = squash(sentence).chars().count();
    if length > QUOTE_MAX_CHARS {
        return Err(HandRefusal::Sentence(format!(
            "{length} characters, at most {QUOTE_MAX_CHARS}"
        )));
    }
    let shown = sentence
        .chars()
        .filter(|character| !character.is_whitespace())
        .count();
    if shown < QUOTE_MIN_CHARS {
        return Err(HandRefusal::Sentence(format!(
            "{shown} characters, at least {QUOTE_MIN_CHARS}"
        )));
    }
    Ok(sentence)
}

/// A relation stated by hand, made from one read: `folder`, and `log`, the read log's text (`None`
/// when there is none). `taken` says whether a folder path is already used by anything on disk.
/// The resulting document passes the write judge before anything is returned.
pub fn new_relation(
    folder: &FolderRead,
    log: Option<&str>,
    request: &RelationRequest<'_>,
    taken: impl Fn(&str) -> bool,
) -> Result<NewRelation, HandRefusal> {
    let RelationRequest {
        from,
        says,
        to,
        basis,
        by,
        when,
        sentence,
        today,
    } = *request;
    let document_of = |slug: &str| {
        folder
            .document(slug)
            .and_then(|read| read.judgement.kind.map(|kind| (read, kind)))
            .ok_or_else(|| HandRefusal::NotADocument(slug.to_string()))
    };
    let (read, from_kind) = document_of(from)?;
    let (_, to_kind) = document_of(to)?;
    if from == to {
        return Err(HandRefusal::Same);
    }
    if !relation_choices(from_kind, to_kind).contains(&says) {
        return Err(HandRefusal::Relation(format!(
            "{} {says} {}",
            from_kind.name(),
            to_kind.name()
        )));
    }
    let (basis, speaker) = basis_and_speaker(folder, basis, by)?;
    day_up_to_today(when, today)?;
    let sentence = sentence_of(sentence)?;
    let note = free_note(folder, when, &taken)?;
    let mut fields: Vec<(&str, String)> = vec![
        ("says", says.to_string()),
        ("to", plain_or_quoted(to)),
        ("basis", basis.name().to_string()),
    ];
    if let Some(speaker) = &speaker {
        fields.push(("by", plain_or_quoted(speaker.slug)));
    }
    fields.extend([
        ("when", when.to_string()),
        ("source", plain_or_quoted(&note)),
        ("quote", double_quoted(sentence)),
    ]);
    let write = claim_with_note(
        folder,
        read,
        log,
        ClaimNote {
            path: &note,
            when,
            speaker: speaker.as_ref().map(|speaker| speaker.title.as_str()),
            sentence,
        },
        &fields,
        today,
    )?;
    Ok(NewRelation { note, write })
}

/// Who said what a person was told: a role of the folder, and its title as the note names it.
struct Speaker<'a> {
    slug: &'a str,
    title: String,
}

/// The basis a person may give a claim by hand (`said` or `seen`, never `written`) and, for
/// `said`, the speaker: `by`, a role of `folder`.
fn basis_and_speaker<'a>(
    folder: &FolderRead,
    basis: &str,
    by: Option<&'a str>,
) -> Result<(Basis, Option<Speaker<'a>>), HandRefusal> {
    let basis = match Basis::parse(basis) {
        Some(Basis::Written) => return Err(HandRefusal::WrittenByHand),
        Some(basis) => basis,
        None => return Err(HandRefusal::Basis(basis.to_string())),
    };
    let by = by.filter(|by| !by.is_empty());
    let speaker = match (basis, by) {
        (Basis::Said, Some(by)) => {
            let role = folder
                .document(by)
                .filter(|read| read.judgement.kind == Some(DocumentType::Role))
                .ok_or_else(|| HandRefusal::Speaker(by.to_string()))?;
            Some(Speaker {
                slug: by,
                title: squash(role.document.text("title").unwrap_or(by)),
            })
        }
        (Basis::Said, None) => return Err(HandRefusal::Speaker(String::new())),
        (_, Some(by)) => return Err(HandRefusal::Speaker(by.to_string())),
        (_, None) => None,
    };
    Ok((basis, speaker))
}

/// `when` is a date on or before `today`, itself a date.
fn day_up_to_today(when: &str, today: &str) -> Result<(), HandRefusal> {
    if !is_date(today) || !is_date(when) || when > today {
        return Err(HandRefusal::When(when.to_string()));
    }
    Ok(())
}

/// The first free note name of `when`. A name is free only when nothing is there and no document
/// cites it: a cited note whose file is missing would make the new claim read as citing that
/// missing source.
fn free_note(
    folder: &FolderRead,
    when: &str,
    taken: &impl Fn(&str) -> bool,
) -> Result<String, HandRefusal> {
    (1..=NAME_NUMBER_LIMIT)
        .map(|number| note_path(when, number))
        .find(|path| {
            !taken(path)
                && !folder.source_files.contains(path)
                && !folder.sources.contains_key(path)
        })
        .ok_or_else(|| HandRefusal::NoFreeName(note_path(when, 0)))
}

/// The typed note a hand-made claim quotes: its path, its day, the speaker's role title for
/// `said`, and the sentence.
struct ClaimNote<'a> {
    path: &'a str,
    when: &'a str,
    speaker: Option<&'a str>,
    sentence: &'a str,
}

/// The write of a claim of `fields` appended to `read`'s document, resting on `note`: the note
/// created, the document changed, and the read log naming the note, in that order. The resulting
/// document passes the write judge before anything is returned.
fn claim_with_note(
    folder: &FolderRead,
    read: &ReadDocument,
    log: Option<&str>,
    note: ClaimNote<'_>,
    fields: &[(&str, String)],
    today: &str,
) -> Result<HandWrite, HandRefusal> {
    let ClaimNote {
        path: note,
        when,
        speaker,
        sentence,
    } = note;
    let note_text = match speaker {
        Some(title) => format!("{when}{NOTE_HEADING_SEPARATOR}{title}\n\n{sentence}\n"),
        None => format!("{when}\n\n{sentence}\n"),
    };
    let document_text = append_claim(&read.document, fields)?;
    let path = format!("{}.md", read.slug);
    let sources = HashMap::from([(note.to_string(), SourceText::Squashed(squash(&note_text)))]);
    judged(
        folder,
        &path,
        &document_text,
        CurrentFile::Text(&read.document.raw),
        &read.judgement.problems,
        sources,
    )?;
    let log_text = append_read_entry(log, today, &[note.to_string()], HAND_WRITER);
    Ok(HandWrite {
        files: vec![
            FileWrite {
                path: note.to_string(),
                before: None,
                after: Some(note_text),
            },
            FileWrite {
                path,
                before: Some(read.document.raw.clone()),
                after: Some(document_text),
            },
            FileWrite {
                path: READ_LOG_PATH.to_string(),
                before: log.map(str::to_string),
                after: Some(log_text),
            },
        ],
    })
}

/// What a person reads by hand on the Measures tab: `goal`'s measure `name` was `value` (as
/// typed) on `when`, as `basis` (`said` by the role `by`, or `seen`), over `sample` cases when
/// given, in `sentence`, on `today`.
#[derive(Debug, Clone, Copy)]
pub struct ReadingRequest<'a> {
    pub goal: &'a str,
    pub name: &'a str,
    pub value: &'a str,
    pub basis: &'a str,
    pub by: Option<&'a str>,
    pub when: &'a str,
    pub sample: Option<&'a str>,
    pub sentence: &'a str,
    pub today: &'a str,
}

/// The note a reading rests on, the measure's name as the reading carries it, and the write: the
/// note created, the goal's document with the `reading` appended, and the read log with the note
/// entered, in that order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewReading {
    pub note: String,
    pub name: String,
    pub write: HandWrite,
}

/// A value of a goal's measure read by hand, made from one read as [`new_relation`] makes a
/// relation. A name the goal's measure claims already carry, compared as fact names are, is
/// written as that measure carries it; any other makes a new measure whose one reading this is.
pub fn new_reading(
    folder: &FolderRead,
    log: Option<&str>,
    request: &ReadingRequest<'_>,
    taken: impl Fn(&str) -> bool,
) -> Result<NewReading, HandRefusal> {
    let ReadingRequest {
        goal,
        name,
        value,
        basis,
        by,
        when,
        sample,
        sentence,
        today,
    } = *request;
    let read = folder
        .document(goal)
        .filter(|read| read.judgement.kind.is_some())
        .ok_or_else(|| HandRefusal::NotADocument(goal.to_string()))?;
    if read.judgement.kind != Some(DocumentType::Goal) {
        return Err(HandRefusal::NotAGoal(goal.to_string()));
    }
    let typed_name = visible_text(name);
    let name_length = typed_name.chars().count();
    if !(FACT_NAME_MIN_CHARS..=FACT_NAME_MAX_CHARS).contains(&name_length) {
        return Err(HandRefusal::MeasureName(format!(
            "{name_length} characters, {FACT_NAME_MIN_CHARS} to {FACT_NAME_MAX_CHARS}"
        )));
    }
    let key = fact_name_key(&typed_name);
    let name = read
        .judgement
        .measure_claims
        .iter()
        .find(|claim| fact_name_key(&claim.name) == key)
        .map_or(typed_name, |claim| claim.name.clone());
    let value = value.trim();
    if plain_number(value).is_none() {
        return Err(HandRefusal::NotANumber(value.to_string()));
    }
    let sample = match sample.map(str::trim).filter(|sample| !sample.is_empty()) {
        Some(typed) => Some(
            positive_whole_number(typed).ok_or_else(|| HandRefusal::Sample(typed.to_string()))?,
        ),
        None => None,
    };
    let (basis, speaker) = basis_and_speaker(folder, basis, by)?;
    day_up_to_today(when, today)?;
    let sentence = sentence_of(sentence)?;
    let note = free_note(folder, when, &taken)?;
    let mut fields: Vec<(&str, String)> = vec![
        ("says", MeasureWord::Reading.name().to_string()),
        ("name", double_quoted(&name)),
        ("value", double_quoted(value)),
    ];
    if let Some(sample) = sample {
        fields.push((SAMPLE, sample.to_string()));
    }
    fields.push(("basis", basis.name().to_string()));
    if let Some(speaker) = &speaker {
        fields.push(("by", plain_or_quoted(speaker.slug)));
    }
    fields.extend([
        ("when", when.to_string()),
        ("source", plain_or_quoted(&note)),
        ("quote", double_quoted(sentence)),
    ]);
    let write = claim_with_note(
        folder,
        read,
        log,
        ClaimNote {
            path: &note,
            when,
            speaker: speaker.as_ref().map(|speaker| speaker.title.as_str()),
            sentence,
        },
        &fields,
        today,
    )?;
    Ok(NewReading { note, name, write })
}

/// A target a person sets by hand on the Measures tab, heard or seen on `today`: `goal`'s measure
/// `name` is to be `bound` (`at_most` or `at_least`) `value` (as typed), judged on `judged` when
/// given, as `basis` (`said` by the role `by`, or `seen`), in `sentence`.
#[derive(Debug, Clone, Copy)]
pub struct TargetRequest<'a> {
    pub goal: &'a str,
    pub name: &'a str,
    pub bound: &'a str,
    pub value: &'a str,
    pub judged: Option<&'a str>,
    pub basis: &'a str,
    pub by: Option<&'a str>,
    pub sentence: &'a str,
    pub today: &'a str,
}

/// The note a target rests on, the measure's name as the target carries it, and the write: the
/// note created, the goal's document with the target appended, and the read log with the note
/// entered, in that order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewTarget {
    pub note: String,
    pub name: String,
    pub write: HandWrite,
}

/// A target for a goal's measure that has none, made from one read as [`new_reading`] makes a
/// value: dated today, the day it was heard or seen. Only a measure the goal already carries takes
/// one, and only while no target stands for it on `today`: changing a target is not a hand write.
pub fn new_target(
    folder: &FolderRead,
    log: Option<&str>,
    request: &TargetRequest<'_>,
    taken: impl Fn(&str) -> bool,
) -> Result<NewTarget, HandRefusal> {
    let TargetRequest {
        goal,
        name,
        bound,
        value,
        judged,
        basis,
        by,
        sentence,
        today,
    } = *request;
    let read = folder
        .document(goal)
        .filter(|read| read.judgement.kind.is_some())
        .ok_or_else(|| HandRefusal::NotADocument(goal.to_string()))?;
    if read.judgement.kind != Some(DocumentType::Goal) {
        return Err(HandRefusal::NotAGoal(goal.to_string()));
    }
    let key = fact_name_key(&visible_text(name));
    let name = read
        .judgement
        .measure_claims
        .iter()
        .find(|claim| fact_name_key(&claim.name) == key)
        .map(|claim| claim.name.clone())
        .ok_or_else(|| HandRefusal::NotAMeasure(name.to_string()))?;
    if !is_date(today) {
        return Err(HandRefusal::When(today.to_string()));
    }
    let has_target = organization_measures(folder, today)
        .goals
        .iter()
        .filter(|measured| measured.slug == read.slug)
        .flat_map(|measured| &measured.measures)
        .any(|measure| fact_name_key(&measure.name) == key && measure.target.is_some());
    if has_target {
        return Err(HandRefusal::HasTarget(name));
    }
    let word = MeasureWord::parse(bound)
        .filter(|word| word.is_target())
        .ok_or_else(|| HandRefusal::Bound(bound.to_string()))?;
    let value = value.trim();
    if plain_number(value).is_none() {
        return Err(HandRefusal::NotANumber(value.to_string()));
    }
    let judged = match judged.map(str::trim).filter(|judged| !judged.is_empty()) {
        Some(day) if is_date(day) => Some(day),
        Some(day) => return Err(HandRefusal::JudgedDay(day.to_string())),
        None => None,
    };
    let (basis, speaker) = basis_and_speaker(folder, basis, by)?;
    let sentence = sentence_of(sentence)?;
    let note = free_note(folder, today, &taken)?;
    let mut fields: Vec<(&str, String)> = vec![
        ("says", word.name().to_string()),
        ("name", double_quoted(&name)),
        ("value", double_quoted(value)),
    ];
    if let Some(judged) = judged {
        fields.push((JUDGED, judged.to_string()));
    }
    fields.push(("basis", basis.name().to_string()));
    if let Some(speaker) = &speaker {
        fields.push(("by", plain_or_quoted(speaker.slug)));
    }
    fields.extend([
        ("when", today.to_string()),
        ("source", plain_or_quoted(&note)),
        ("quote", double_quoted(sentence)),
    ]);
    let write = claim_with_note(
        folder,
        read,
        log,
        ClaimNote {
            path: &note,
            when: today,
            speaker: speaker.as_ref().map(|speaker| speaker.title.as_str()),
            sentence,
        },
        &fields,
        today,
    )?;
    Ok(NewTarget { note, name, write })
}

/// The frontmatter's lines: each line's byte range in the file, its ending included.
fn region_lines(document: &OrganizationDocument) -> Vec<std::ops::Range<usize>> {
    let mut lines = Vec::new();
    let mut start = document.region.start;
    for line in document.region_text().split_inclusive('\n') {
        lines.push(start..start + line.len());
        start += line.len();
    }
    lines
}

/// `document`'s text with one claim of `fields` (keys and YAML scalars, in order) appended to its
/// `claims` list, in the list's own indentation and the file's line ending. Every other byte stays,
/// but for `[]` of an empty `claims: []`, which a block item cannot follow.
fn append_claim(
    document: &OrganizationDocument,
    fields: &[(&str, String)],
) -> Result<String, HandRefusal> {
    let raw = document.raw.as_str();
    let lines = region_lines(document);
    let line_text = |line: usize| {
        line.checked_sub(1)
            .and_then(|at| lines.get(at))
            .and_then(|range| raw.get(range.clone()))
            .unwrap_or_default()
            .trim_end_matches(['\n', '\r'])
    };
    let is_content = |line: usize| {
        let trimmed = line_text(line).trim();
        !trimmed.is_empty() && !trimmed.starts_with('#')
    };
    let end_of = |line: usize| {
        line.checked_sub(1)
            .and_then(|at| lines.get(at))
            .map_or(document.region.end, |range| range.end)
    };
    let ending = document.line_ending;
    let layout = |why: &str| HandRefusal::ClaimsLayout(why.to_string());
    let claim_text = |dash: &str, column: usize| {
        fields
            .iter()
            .enumerate()
            .map(|(at, (key, value))| {
                let lead = if at == 0 {
                    dash.to_string()
                } else {
                    " ".repeat(column)
                };
                format!("{lead}{key}: {value}{ending}")
            })
            .collect::<String>()
    };
    let mut edited = raw.to_string();
    match (&document.claims, document.claims().last()) {
        (ClaimsField::List(_), Some(last)) => {
            let first = line_text(last.line);
            let dash: String = first.chars().take(last.column).collect();
            let is_block_item = dash.trim() == "-" && dash.chars().all(|c| c == ' ' || c == '-');
            if !is_block_item || last.fields.is_none() {
                return Err(layout("not-a-block-list"));
            }
            let indent = |line: usize| {
                let text = line_text(line);
                text.len() - text.trim_start_matches(' ').len()
            };
            let mut end = last.line + 1;
            while end <= lines.len() && (!is_content(end) || indent(end) >= last.column) {
                end += 1;
            }
            let last_content = (last.line..end)
                .rev()
                .find(|line| is_content(*line))
                .unwrap_or(last.line);
            edited.insert_str(end_of(last_content), &claim_text(&dash, last.column));
        }
        (ClaimsField::List(_), None) => {
            let line = (1..=lines.len())
                .find(|line| line_text(*line).starts_with("claims:"))
                .ok_or_else(|| layout("no-claims-key"))?;
            let text = line_text(line);
            let value = text.trim_start_matches("claims:");
            let value_only = value.split(" #").next().unwrap_or_default().trim();
            let start = lines
                .get(line - 1)
                .map_or(document.region.start, |range| range.start);
            match value_only {
                "" => edited.insert_str(end_of(line), &claim_text("  - ", 4)),
                "[]" => {
                    let rest = value.split_once("[]").map(|(_, rest)| rest).unwrap_or("");
                    let new_line = format!("claims:{rest}{ending}");
                    edited.replace_range(start..end_of(line), &new_line);
                    edited.insert_str(start + new_line.len(), &claim_text("  - ", 4));
                }
                _ => return Err(layout("not-a-block-list")),
            }
        }
        _ => return Err(layout("claims-not-a-list")),
    }
    check_only_the_claim_was_added(document, &edited, fields)?;
    Ok(edited)
}

/// The edit reads back with the same keys, the same claims and one more holding exactly `fields`,
/// and the same text outside the frontmatter.
fn check_only_the_claim_was_added(
    before: &OrganizationDocument,
    edited: &str,
    fields: &[(&str, String)],
) -> Result<(), HandRefusal> {
    let not_exact = || HandRefusal::ClaimsLayout("edit-not-exact".into());
    let after = OrganizationDocument::read(edited).map_err(|_| not_exact())?;
    let other_keys = |document: &OrganizationDocument| {
        document
            .keys
            .iter()
            .filter(|(key, _)| key != "claims")
            .cloned()
            .collect::<Vec<_>>()
    };
    let (Some((added, kept)), old) = (after.claims().split_last(), before.claims()) else {
        return Err(not_exact());
    };
    let same_claims = kept.len() == old.len()
        && kept
            .iter()
            .zip(old)
            .all(|(new, old)| new.fields == old.fields);
    let added_fields = added.fields.as_ref().map(|fields| {
        fields
            .iter()
            .map(|(key, value)| (key.as_str(), value.text().map(str::to_string)))
            .collect::<Vec<_>>()
    });
    let intended: Vec<(&str, Option<String>)> = fields
        .iter()
        .map(|(key, value)| (*key, Some(scalar_value(value))))
        .collect();
    let outside_unchanged = before.raw.get(..before.region.start)
        == after.raw.get(..after.region.start)
        && before.raw.get(before.region.end..) == after.raw.get(after.region.end..);
    let exact = same_claims
        && added_fields.as_deref() == Some(intended.as_slice())
        && other_keys(before) == other_keys(&after)
        && outside_unchanged;
    if exact {
        Ok(())
    } else {
        Err(not_exact())
    }
}

/// The text a scalar this module wrote reads back as.
fn scalar_value(written: &str) -> String {
    let Some(inner) = written
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
    else {
        return written.to_string();
    };
    let mut text = String::with_capacity(inner.len());
    let mut characters = inner.chars();
    while let Some(character) = characters.next() {
        if character != '\\' {
            text.push(character);
            continue;
        }
        match characters.next() {
            Some('t') => text.push('\t'),
            Some(width @ ('u' | 'U')) => {
                let digits: String = characters
                    .by_ref()
                    .take(if width == 'u' { 4 } else { 8 })
                    .collect();
                if let Some(decoded) = u32::from_str_radix(&digits, 16)
                    .ok()
                    .and_then(char::from_u32)
                {
                    text.push(decoded);
                }
            }
            Some(other) => text.push(other),
            None => {}
        }
    }
    text
}

/// What a file of a receipt is now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileNow<'a> {
    Absent,
    Text(&'a str),
    /// There, but not readable as text.
    Unreadable,
}

/// Whether `path` is a file a hand write makes: an organization document, the read log, or a note.
fn hand_written_path(path: &str) -> bool {
    let document = path
        .strip_suffix(".md")
        .is_some_and(|slug| type_of_document_slug(slug).is_some());
    let note = path
        .strip_prefix(NOTES_DIR)
        .and_then(|rest| rest.strip_prefix('/'))
        .and_then(|name| name.strip_suffix(".md"))
        .and_then(|stem| stem.rsplit_once('-'))
        .is_some_and(|(date, number)| {
            is_date(date) && !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit())
        });
    document || note || path == READ_LOG_PATH
}

/// The first document of `folder` other than `slug` with a claim whose `to` or `by` is `slug`.
fn linking_document<'a>(folder: &'a FolderRead, slug: &str) -> Option<&'a str> {
    folder
        .documents
        .iter()
        .filter(|read| read.slug != slug)
        .find(|read| {
            read.document.claims().iter().any(|claim| {
                ["to", "by"]
                    .iter()
                    .any(|key| claim.get(key).and_then(|value| value.text()) == Some(slug))
            })
        })
        .map(|read| read.slug.as_str())
}

/// The Undo of the hand write `receipt` describes, given what each of its files is `now`: the
/// created files removed, and each changed file with the stretch the write changed put back.
/// Refused, changing nothing, when any of them is no longer the version the write left; the read
/// log, which only grows, when the stretch the write added no longer sits where it was written;
/// and while a document of `folder` links to a document the write created.
pub fn undo_hand_write<'a>(
    receipt: &HandReceipt,
    folder: &FolderRead,
    now: impl Fn(&str) -> FileNow<'a>,
) -> Result<HandWrite, HandRefusal> {
    let mut paths = BTreeSet::new();
    let every_path = receipt
        .created
        .iter()
        .map(|file| &file.path)
        .chain(receipt.changed.iter().map(|file| &file.path));
    for path in every_path {
        if !hand_written_path(path) || !paths.insert(path.as_str()) {
            return Err(HandRefusal::Receipt(path.clone()));
        }
    }
    let as_left = |path: &str, version: &str| match now(path) {
        FileNow::Text(text) if version_of(text) == version => Ok(text),
        _ => Err(HandRefusal::ChangedSince(path.to_string())),
    };
    let mut files = Vec::new();
    for changed in &receipt.changed {
        let end = changed.at + changed.written.len();
        let text = if changed.path == READ_LOG_PATH {
            // The log only grows, and every relation, "mark read" and agent read adds to it: a
            // later entry leaves this write's stretch at its offset, which is all Undo needs.
            match now(&changed.path) {
                FileNow::Text(text) if text.get(changed.at..end) == Some(&changed.written) => text,
                _ => return Err(HandRefusal::ChangedSince(changed.path.clone())),
            }
        } else {
            as_left(&changed.path, &changed.version)?
        };
        if text.get(changed.at..end) != Some(changed.written.as_str()) {
            return Err(HandRefusal::Receipt(changed.path.clone()));
        }
        let mut restored = text.to_string();
        restored.replace_range(changed.at..end, &changed.replaced);
        files.push(FileWrite {
            path: changed.path.clone(),
            before: Some(text.to_string()),
            after: Some(restored),
        });
    }
    for created in &receipt.created {
        let text = as_left(&created.path, &created.version)?;
        if let Some(slug) = created.path.strip_suffix(".md") {
            if let Some(linking) = linking_document(folder, slug) {
                return Err(HandRefusal::UndoLinked(linking.to_string()));
            }
        }
        files.push(FileWrite {
            path: created.path.clone(),
            before: Some(text.to_string()),
            after: None,
        });
    }
    Ok(HandWrite { files })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_changed_stretch_is_the_one_place_two_texts_differ() {
        assert_eq!(changed_stretch("ab", "abcd"), (2, "", "cd"));
        assert_eq!(
            changed_stretch("a: []\nb", "a:\n  - x\nb"),
            (2, " []", "\n  - x")
        );
        assert_eq!(changed_stretch("x", "x"), (1, "", ""));
        // A shared first byte of two different characters is not a place to cut.
        assert_eq!(
            changed_stretch("\u{D55C}", "\u{D560}"),
            (0, "\u{D55C}", "\u{D560}")
        );
    }

    #[test]
    fn a_title_makes_a_slug_of_its_words_in_any_script_or_none() {
        assert_eq!(
            slug_of_title("Approving a refund above 500").as_deref(),
            Some("approving-a-refund-above-500")
        );
        assert_eq!(
            slug_of_title("SAP \u{B2F4}\u{B2F9}").as_deref(),
            Some("sap-\u{B2F4}\u{B2F9}")
        );
        // Decomposed Hangul (as a macOS file name pastes) makes the composed slug.
        assert_eq!(
            slug_of_title("\u{1112}\u{116A}\u{11AB}\u{BD88} (\u{C2B9}\u{C778})").as_deref(),
            Some("\u{D658}\u{BD88}-\u{C2B9}\u{C778}")
        );
        assert_eq!(slug_of_title("?! \u{2192} ..."), None);
        let long = slug_of_title(&"\u{B2E8}\u{C5B4} ".repeat(40)).unwrap();
        assert!(
            long.chars().count() <= SLUG_MAX_CHARS && long.ends_with("\u{B2E8}\u{C5B4}"),
            "{long}"
        );
        assert_eq!(
            slug_of_title(&"\u{AC00}".repeat(90)).map(|slug| slug.chars().count()),
            Some(SLUG_MAX_CHARS)
        );
    }

    #[test]
    fn a_double_quoted_scalar_reads_back_as_the_text() {
        for text in [
            "plain",
            "a \"quoted\" \\ back: # not a comment",
            "tab\there",
            "zero\u{200B}width and \u{1F600}",
            "\u{E0001}tag",
        ] {
            let yaml = format!("---\nv: {}\n---\n", double_quoted(text));
            let read = OrganizationDocument::read(yaml.as_str()).unwrap();
            assert_eq!(read.text("v"), Some(text), "{yaml}");
            assert_eq!(scalar_value(&double_quoted(text)), text);
        }
    }

    #[test]
    fn what_the_judge_finds_new_refuses_with_its_own_codes_and_what_was_there_does_not() {
        let folder = crate::folder_read::judge_folder(
            Vec::new(),
            |_| HashMap::new(),
            Vec::new(),
            BTreeSet::new(),
        );
        let path = "organization/decisions/refunds.md";
        let text = "---\ntype: decision\ntitle: Refunds\nsummary: Refunds\nclaims:\n  - says: threshold\n    value: \"500\"\n    basis: seen\n    when: 2026-11-20\n    source: sources/notes/2026-11-20-1.md\n    quote: \"above 500\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";
        let note = |words: &str| {
            HashMap::from([(
                "sources/notes/2026-11-20-1.md".to_string(),
                SourceText::Squashed(words.into()),
            )])
        };
        assert_eq!(
            judged(
                &folder,
                path,
                text,
                CurrentFile::Absent,
                &[],
                note("above 500 it goes")
            ),
            Ok(())
        );
        let refused = judged(
            &folder,
            path,
            text,
            CurrentFile::Absent,
            &[],
            note("above 900"),
        )
        .unwrap_err();
        assert_eq!(refused.code(), "judged");
        assert_eq!(
            refused.detail(),
            "quote-not-in-source organization/decisions/refunds claim 1"
        );
        let HandRefusal::Judged(problems) = refused else {
            unreachable!()
        };
        assert_eq!(
            judged(
                &folder,
                path,
                text,
                CurrentFile::Absent,
                &problems,
                note("above 900")
            ),
            Ok(()),
            "a problem the document already had is not the hand write's"
        );
        let refused = judged(
            &folder,
            "notes.md",
            text,
            CurrentFile::Absent,
            &[],
            note("above 500"),
        );
        assert_eq!(
            refused.unwrap_err().detail(),
            "outside-organization notes.md"
        );
    }

    #[test]
    fn only_the_files_a_hand_write_makes_may_be_in_a_receipt() {
        for path in [
            "organization/roles/lead.md",
            "organization/_log.md",
            "sources/notes/2026-12-05-1.md",
            "sources/notes/2026-12-05-12.md",
        ] {
            assert!(hand_written_path(path), "{path}");
        }
        for path in [
            "sources/manual.md",
            "sources/notes/2026-12-05-.md",
            "sources/notes/today-1.md",
            "sources/notes/2026-12-05-1.md/x",
            "capabilities/x.md",
            "organization/roles/../../x.md",
            "README.md",
        ] {
            assert!(!hand_written_path(path), "{path}");
        }
    }
}
