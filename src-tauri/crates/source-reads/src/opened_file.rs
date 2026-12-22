//! A source file opened for a read: its bytes decoded, split into lines and outlined, under the
//! same path policy and stable-read checks whichever read asks for it.

use std::cell::{OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use confined_files::{FileStamp, PlainParts, SourceRoot, hex_digest, sha256_digest};

use crate::file_outline::{FileOutline, OutlineDeclaration, outline_file};
use crate::import_bindings::{Imports, read_imports};
use crate::path_policy::path_refusal;
use crate::refusal_reason::RefusalReason;
use crate::source_lines::{Lines, SourceLines};

/// The largest source file a read opens.
pub const MAX_FILE_BYTES: usize = 256 * 1024;

pub struct OpenedFile {
    pub path: String,
    pub bytes: usize,
    pub sha256: [u8; 32],
    /// The stamp of the file these bytes were read from.
    pub stamp: FileStamp,
    lines: SourceLines,
    pub outline: FileOutline,
    imports: OnceCell<Imports>,
}

impl OpenedFile {
    pub fn lines(&self) -> Lines<'_> {
        self.lines.lines()
    }

    /// The file's SHA-256 as an answer names it.
    pub fn sha256_hex(&self) -> String {
        hex_digest(&self.sha256)
    }

    pub fn declarations(&self) -> &[OutlineDeclaration] {
        &self.outline.declarations
    }

    /// What the file imports, read on first use.
    pub fn imports(&self) -> &Imports {
        self.imports
            .get_or_init(|| read_imports(&self.path, self.lines()))
    }
}

/// Opens `path` under `root`, or says why it may not be read.
pub fn open_source_file(
    root: &SourceRoot,
    path: &str,
    ignore: &HashSet<String>,
) -> Result<OpenedFile, RefusalReason> {
    if let Some(reason) = path_refusal(path, ignore) {
        return Err(reason);
    }
    let parts: Vec<&str> = path.split('/').collect();
    let plain = PlainParts::new(&parts).map_err(RefusalReason::from)?;
    let file = root
        .read_repository_file(&plain, MAX_FILE_BYTES as u64)
        .map_err(RefusalReason::from)?;
    let bytes = file.bytes;
    if bytes.contains(&0) {
        return Err(RefusalReason::BinarySource);
    }
    let sha256 = sha256_digest(&bytes);
    let size = bytes.len();
    // The bytes become the text without a copy; a leading byte-order mark stays, as a quoted line
    // must show what the file holds.
    let text = String::from_utf8(bytes).map_err(|_| RefusalReason::InvalidUtf8)?;
    Ok(OpenedFile {
        path: path.to_string(),
        bytes: size,
        sha256,
        stamp: file.stamp,
        outline: outline_file(&text, path),
        lines: SourceLines::new(text),
        imports: OnceCell::new(),
    })
}

/// The files one call opens, each read once: a selector and the context of another read see the
/// same bytes, and a refusal is remembered with its reason.
pub struct FileOpener<'a> {
    root: &'a SourceRoot,
    ignore: &'a HashSet<String>,
    held: RefCell<HashMap<String, Result<Rc<OpenedFile>, RefusalReason>>>,
}

impl<'a> FileOpener<'a> {
    pub fn new(root: &'a SourceRoot, ignore: &'a HashSet<String>) -> Self {
        Self {
            root,
            ignore,
            held: RefCell::new(HashMap::new()),
        }
    }

    pub fn open_or_refuse(&self, path: &str) -> Result<Rc<OpenedFile>, RefusalReason> {
        if let Some(held) = self.held.borrow().get(path) {
            return held.clone();
        }
        let opened = open_source_file(self.root, path, self.ignore).map(Rc::new);
        self.held
            .borrow_mut()
            .insert(path.to_string(), opened.clone());
        opened
    }

    pub fn open(&self, path: &str) -> Option<Rc<OpenedFile>> {
        self.open_or_refuse(path).ok()
    }
}
