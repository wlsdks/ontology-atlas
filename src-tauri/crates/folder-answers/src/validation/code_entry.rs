//! The code file a concept starts in and the lines its document cites there, for the reader beside
//! the map.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;

use answer_format::whitespace::{is_whitespace, trim};
use open_folder::{DocumentRow, OpenFolder};
use serde::Serialize;
use vault_document::frontmatter::{Frontmatter, Value};
use vault_document::nfc;

use super::NOTE_UNKNOWN;
use super::note_text::NoteReader;

/// Lines of the entry file, both ends included.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct CodeRange {
    pub start_line: u32,
    pub end_line: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct CodeEntry {
    /// `/`-separated, in NFC, relative to the code folder.
    pub path: String,
    /// In the order the document cites them.
    pub ranges: Vec<CodeRange>,
    /// The document's `path:` names this very file, so taking `path:` out takes the file away.
    pub is_own: bool,
}

/// The note whose entry is asked for, as the folder holds it; its file is read after.
#[derive(Debug)]
pub struct CodeEntryAsked {
    root: PathBuf,
    note: Arc<DocumentRow>,
}

pub fn ask_code_entry(folder: &OpenFolder, slug: &str) -> Result<CodeEntryAsked, &'static str> {
    let note = folder.notes().iter().find(|note| &*note.slug == slug);
    Ok(CodeEntryAsked {
        root: folder.root_path().to_path_buf(),
        note: Arc::clone(note.ok_or(NOTE_UNKNOWN)?),
    })
}

impl CodeEntryAsked {
    /// The entry of the note as its file stands now, or `None` for one that names no code. A file
    /// that cannot be read still starts where its held keys say, citing nothing.
    /// O(bytes of the note).
    pub fn answer(self) -> Option<CodeEntry> {
        match NoteReader::of(&self.root).document(&self.note.path) {
            Some(document) => code_entry(document.frontmatter(), &document.body()),
            None => code_entry(&self.note.frontmatter, ""),
        }
    }
}

/// `path:`, or the first file cited inside it when it names a folder, or the first file cited when
/// there is no `path:`.
pub(super) fn code_entry(frontmatter: &Frontmatter, body: &str) -> Option<CodeEntry> {
    let cites = cited_lines(body);
    let stated = match frontmatter.get("path") {
        Some(Value::Text(path)) => Some(path),
        Some(Value::List(paths)) => paths.first(),
        _ => None,
    };
    let declared = stated
        .map(|path| normalized(path))
        .filter(|path| !path.is_empty());
    let is_one_path = matches!(frontmatter.get("path"), Some(Value::Text(_)));
    let path = match declared.clone() {
        Some(declared) => {
            let is_inside = |path: &str| {
                path.strip_prefix(declared.as_str())
                    .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
            };
            let inside = cites.iter().find(|(path, _)| is_inside(path));
            inside.map_or(declared, |(path, _)| path.clone())
        }
        None => cites.first()?.0.clone(),
    };
    let ranges = cites
        .into_iter()
        .filter(|(cited, _)| *cited == path)
        .map(|(_, range)| range)
        .collect();
    let is_own = is_one_path && declared.as_ref() == Some(&path);
    Some(CodeEntry {
        path,
        ranges,
        is_own,
    })
}

/// One form for a path: forward slashes, no `./` or trailing slash, NFC.
fn normalized(path: &str) -> String {
    let composed = nfc(path);
    let forward = trim(&composed).replace('\\', "/");
    without_here(&forward).trim_end_matches('/').to_string()
}

fn without_here(path: &str) -> &str {
    path.trim_start_matches("./")
}

/// The most lines a cite spans, as `build-depth` bounds one: a longer span is prose.
const CITE_MAX_LINES: u32 = 400;

/// Every distinct range a body cites (`path:L40-L52`, `path:L40`), in the order written. The path
/// may hold brackets (`app/[locale]/(shop)`). O(body).
fn cited_lines(body: &str) -> Vec<(String, CodeRange)> {
    let mut seen = HashSet::new();
    let mut cites = Vec::new();
    let mut rest = body;
    loop {
        let start = rest.trim_start_matches(ends_a_token);
        if start.is_empty() {
            return cites;
        }
        let token_end = start.find(ends_a_token).unwrap_or(start.len());
        let (token, after_token) = start.split_at(token_end);
        let Some((path, digits_at)) = last_line_mark(token) else {
            rest = after_token;
            continue;
        };
        let (first, after_first) = number(start.get(digits_at..).unwrap_or_default());
        let (last, after) = range_end(after_first).unwrap_or((first, after_first));
        rest = after;
        let path = without_here(without_open_brackets(path));
        let (Some(first), Some(last)) = (first, last) else {
            continue;
        };
        let range = CodeRange {
            start_line: first.min(last),
            end_line: first.max(last),
        };
        let is_cite = path.contains(['.', '/'])
            && range.start_line >= 1
            && range.end_line - range.start_line < CITE_MAX_LINES;
        if is_cite && seen.insert((path.to_string(), range)) {
            cites.push((normalized(path), range));
        }
    }
}

fn ends_a_token(character: char) -> bool {
    is_whitespace(character) || matches!(character, '`' | '\'' | '"' | '<' | '>' | '|' | ',' | ';')
}

/// The path before the token's last `:L` and a digit, and where that digit stands.
fn last_line_mark(token: &str) -> Option<(&str, usize)> {
    token.rmatch_indices(":L").find_map(|(at, mark)| {
        let digits_at = at + mark.len();
        let digits = token.get(digits_at..)?;
        let is_mark = at > 0 && digits.starts_with(|next: char| next.is_ascii_digit());
        is_mark.then_some((token.get(..at)?, digits_at))
    })
}

/// The digits `text` starts with, as a line number when one can hold them, and the rest.
fn number(text: &str) -> (Option<u32>, &str) {
    let end = text
        .find(|next: char| !next.is_ascii_digit())
        .unwrap_or(text.len());
    let (digits, rest) = text.split_at(end);
    (digits.parse().ok(), rest)
}

/// `-L52`, `–52` or ` - L52` after a cite's first line.
fn range_end(text: &str) -> Option<(Option<u32>, &str)> {
    let after_dash = text
        .trim_start_matches(is_whitespace)
        .strip_prefix(['-', '\u{2013}'])?
        .trim_start_matches(is_whitespace);
    let digits = after_dash.strip_prefix('L').unwrap_or(after_dash);
    digits
        .starts_with(|next: char| next.is_ascii_digit())
        .then(|| number(digits))
}

/// Prose brackets around a cite join its token; a leading one with no partner is shed.
fn without_open_brackets(token: &str) -> &str {
    let mut path = token;
    while let Some(opener) = path.chars().next() {
        let closer = match opener {
            '(' => ')',
            '[' => ']',
            '{' => '}',
            _ => break,
        };
        if path.len() < 2 || path.matches(opener).count() <= path.matches(closer).count() {
            break;
        }
        path = path.get(1..).unwrap_or_default();
    }
    path
}
