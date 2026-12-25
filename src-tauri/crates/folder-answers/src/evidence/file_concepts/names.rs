//! The names of files and folders as the paths of concepts are compared with them.

use std::borrow::Cow;

use vault_document::nfc;

use super::{FILE_PATH_BYTES_MAX, FOLDERS_MAX};

/// A path, and itself in lower case: worked out once, however many folders over it are looked up.
#[derive(Debug, Clone, Copy)]
pub(super) struct Spelled<'p> {
    pub(super) path: &'p str,
    pub(super) folded: &'p str,
}

impl Spelled<'_> {
    /// The folder it lies in; empty at the top.
    pub(super) fn folder(self) -> Self {
        Self {
            path: parent_of(self.path),
            folded: parent_of(self.folded),
        }
    }

    /// Itself, then every folder over it, the deepest first; the top is none of them.
    pub(super) fn with_folders_over(self) -> impl Iterator<Item = Self> {
        let over = |place: &Self| Some(place.folder()).filter(|over| !over.path.is_empty());
        std::iter::successors(Some(self), over)
    }
}

/// Whether the last part of a path reads as a file's name. Only names are known here, and a folder
/// taken for a file would make everything beside it look alike.
pub(super) fn names_a_file(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.trim_start_matches('.').contains('.')
}

/// A path as text, without a look at the disk: `/`-separated, composed (NFC), and with `.`, `..`
/// and doubled separators worked out.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Named {
    /// Begins with `/`; a Windows drive is its first part.
    Absolute(String),
    /// Has no leading `/` and stays under the folder it is read from.
    Relative(String),
}

impl Named {
    /// `None` for a path that names nothing: empty, the folder itself, one that climbs out of the
    /// folder it is read from, or one past the limits above.
    pub(super) fn of(path: &str) -> Option<Self> {
        if path.is_empty() || path.len() > FILE_PATH_BYTES_MAX || path.contains('\0') {
            return None;
        }
        let is_absolute = is_absolute(path);
        let slashed = if path.contains('\\') {
            Cow::Owned(path.replace('\\', "/"))
        } else {
            Cow::Borrowed(path)
        };
        let whole = slashed.strip_prefix("//?/").unwrap_or(&slashed);
        let mut parts: Vec<&str> = Vec::new();
        for part in whole.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    let left = parts.pop();
                    if left.is_none() && !is_absolute {
                        return None;
                    }
                }
                part => parts.push(part),
            }
        }
        // macOS keeps these three under `/private` and names them both ways.
        if is_absolute && matches!(parts.as_slice(), ["private", "tmp" | "var" | "etc", ..]) {
            parts.remove(0);
        }
        if parts.is_empty() || parts.len() > FOLDERS_MAX {
            return None;
        }
        let joined = parts.join("/");
        let composed = nfc(&joined);
        Some(if is_absolute {
            Self::Absolute(format!("/{composed}"))
        } else {
            Self::Relative(composed.into_owned())
        })
    }
}

/// Whether a path begins at the top of a disk: `/`, `\` or a Windows drive.
pub(super) fn is_absolute(path: &str) -> bool {
    match path.as_bytes() {
        [b'/' | b'\\', ..] => true,
        [letter, b':', b'/' | b'\\', ..] => letter.is_ascii_alphabetic(),
        _ => false,
    }
}

/// The folders that hold `path`, the deepest first; the top of its repository is none of them.
pub(super) fn folders_over(path: &str) -> impl Iterator<Item = &str> {
    let named = |(slash, _): (usize, _)| path.get(..slash).filter(|folder| !folder.is_empty());
    path.rmatch_indices('/').filter_map(named)
}

/// `path` itself, then every folder over it, the deepest first.
pub(super) fn with_folders_over(path: &str) -> impl Iterator<Item = &str> {
    std::iter::once(path).chain(folders_over(path))
}

/// The folder a path lies in; empty at the top.
pub(super) fn parent_of(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(folder, _)| folder)
}

pub(super) fn depth_of(path: &str) -> usize {
    path.split('/').count()
}

/// A file's name up to its first dot: `refund` for `src/refund.ts` and `src/refund.test.ts`.
pub(super) fn stem_of(path: &str) -> &str {
    let name = path.rsplit('/').next().unwrap_or(path);
    let name = name.trim_start_matches('.');
    name.split('.').next().unwrap_or(name)
}

/// `HTMLPage`, `html-page` and `html_page` as their words in lower case, in any script.
pub(super) fn words_of(name: &str) -> Vec<String> {
    let mut words = vec![String::new()];
    let mut characters = name.chars().peekable();
    let mut before = None;
    while let Some(character) = characters.next() {
        let starts_word = character.is_uppercase()
            && (before.is_some_and(|before: char| !before.is_uppercase())
                || characters.peek().is_some_and(|next| next.is_lowercase()));
        if starts_word || !character.is_alphanumeric() {
            words.push(String::new());
        }
        if let Some(word) = words.last_mut().filter(|_| character.is_alphanumeric()) {
            word.extend(character.to_lowercase());
        }
        before = Some(character);
    }
    words.retain(|word| !word.is_empty());
    words
}
