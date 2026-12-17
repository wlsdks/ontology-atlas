//! The folder as Compile's tools read it: each file is opened only below the folder the person
//! granted, after every link is followed, and never grows past a size in memory.

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::SystemTime;

use confined_files::{FileSnapshot, VaultRoot, names_hidden_or_credential_file, sha256_hex};

use super::super::command::TurnControl;
use super::super::ordered_json::Json;
use super::protocol::{CompilePage, PageSnapshot};
use super::related_pages::{PageIndex, is_ranked};
use super::tools::{SourceFile, Surroundings, Unreadable};
use crate::vault::grants::is_vault_granted;
use crate::vault::read::whole_milliseconds_since_epoch;

/// The largest file opened, the limit every other reader of raw sources has.
const FILE_MAX_BYTES: u64 = raw_source_text::SOURCE_MAX_BYTES;

pub(super) struct VaultFolder<'a> {
    vault: VaultRoot,
    /// The pages the Library lists.
    pages: &'a [CompilePage],
    listed: HashSet<&'a str>,
    /// Built at the turn's first source read.
    index: Option<PageIndex>,
    control: &'a TurnControl,
}

impl<'a> VaultFolder<'a> {
    /// `root` is a granted folder, resolved.
    pub(super) fn open(
        root: &std::path::Path,
        pages: &'a [CompilePage],
        control: &'a TurnControl,
    ) -> Result<VaultFolder<'a>, String> {
        Ok(VaultFolder {
            vault: VaultRoot::open(root).map_err(|error| error.to_string())?,
            pages,
            listed: pages.iter().map(|page| page.slug.as_str()).collect(),
            index: None,
            control,
        })
    }

    /// One version of the file, or `None` when nothing is at that name.
    fn read(&self, relative: &str) -> Result<Option<FileSnapshot>, Unreadable> {
        // Asked at every read: the person may take the folder back while a turn runs.
        if !is_vault_granted(self.vault.path()) {
            return Err(Unreadable);
        }
        let file = self
            .vault
            .confined_file(&PathBuf::from(relative))
            .ok_or(Unreadable)?;
        let Some(stamp) = file.stamp().map_err(|_| Unreadable)? else {
            // A link to nowhere and a folder are at that name too, and neither is a page.
            return match std::fs::symlink_metadata(file.as_path()) {
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
                _ => Err(Unreadable),
            };
        };
        if stamp.size() > FILE_MAX_BYTES || self.leads_to_a_private_file(relative, file.as_path()) {
            return Err(Unreadable);
        }
        file.read_snapshot().map_err(|_| Unreadable)
    }

    /// Whether a plain name is a link to a hidden or credential file of the folder.
    fn leads_to_a_private_file(&self, relative: &str, path: &std::path::Path) -> bool {
        let Ok(real) = std::fs::canonicalize(path) else {
            return true;
        };
        let Ok(below) = real.strip_prefix(self.vault.path()) else {
            return true;
        };
        let below = below.to_string_lossy().replace('\\', "/");
        names_hidden_or_credential_file(&below) && !names_hidden_or_credential_file(relative)
    }

    fn page_text(&self, slug: &str) -> Result<Option<PageSnapshot>, Unreadable> {
        Ok(self
            .read(&format!("{slug}.md"))?
            .map(|snapshot| PageSnapshot {
                mtime: i64::try_from(snapshot.stamp.modified_whole_milliseconds())
                    .unwrap_or_default(),
                text: as_web_text(snapshot.bytes),
            }))
    }

    fn build_index(&self) -> PageIndex {
        let mut index = PageIndex::default();
        for page in self.pages.iter().filter(|page| is_ranked(&page.slug)) {
            // Stopped: the search's answer goes nowhere.
            if self.control.is_halted() {
                break;
            }
            let text = self.page_text(&page.slug).ok().flatten();
            index.add(
                &page.slug,
                &page.title,
                text.as_ref().map(|page| page.text.as_str()),
            );
        }
        index
    }
}

/// The text a browser's `File.text()` gives, which Allow compares the page with: no byte order
/// mark, and U+FFFD for bytes that are not UTF-8.
fn as_web_text(bytes: Vec<u8>) -> String {
    let text = String::from_utf8(bytes)
        .unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).into_owned());
    match text.strip_prefix('\u{feff}') {
        Some(rest) => rest.to_string(),
        None => text,
    }
}

impl Surroundings for VaultFolder<'_> {
    fn source(&mut self, path: &str) -> Result<SourceFile, Unreadable> {
        let snapshot = self.read(path)?.ok_or(Unreadable)?;
        Ok(SourceFile {
            sha256: sha256_hex(&snapshot.bytes),
            bytes: snapshot.bytes,
        })
    }

    fn page(&mut self, slug: &str) -> Result<Option<PageSnapshot>, Unreadable> {
        match self.page_text(slug)? {
            // A page the Library lists and the disk does not have is not free to be written.
            None if self.listed.contains(slug) => Err(Unreadable),
            page => Ok(page),
        }
    }

    fn related(&mut self, path: &str, text: &str) -> Option<Json> {
        if self.index.is_none() {
            self.index = Some(self.build_index());
        }
        let index = self.index.as_ref()?;
        Some(index.search(path, text).to_json())
    }

    fn now_ms(&self) -> i64 {
        i64::try_from(whole_milliseconds_since_epoch(SystemTime::now())).unwrap_or_default()
    }

    fn receipt(&mut self) -> String {
        uuid::Uuid::new_v4().to_string()
    }
}
