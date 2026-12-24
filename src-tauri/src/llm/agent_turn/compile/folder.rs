//! The folder as Compile's tools read it: each file is opened only below the folder the person
//! granted, by a read that refuses a link anywhere on its path and a hidden or credential name,
//! and never grows past a size in memory. The bytes checked are the bytes sent: one open.

use std::collections::HashSet;
use std::time::SystemTime;

use confined_files::{
    PlainParts, RawSourcePath, RepositoryFileRefusal, ScanRoots, SourceRoot, VaultRoot,
    epoch_milliseconds, names_hidden_or_credential_file, sha256_hex,
};

use super::super::command::TurnControl;
use super::super::ordered_json::Json;
use super::protocol::{CompilePage, PageSnapshot};
use super::related_pages::{PageIndex, is_ranked};
use super::tools::{SourceFile, Surroundings, Unreadable};
use crate::llm::folder_side::FolderSide;

/// The largest file opened, the limit every other reader of raw sources has.
const FILE_MAX_BYTES: u64 = raw_source_text::SOURCE_MAX_BYTES;

pub(super) struct VaultFolder<'a> {
    vault: VaultRoot,
    /// The same folder, for the no-follow read of a page, which is not below `sources/`.
    pages_root: SourceRoot,
    /// The pages the Library lists.
    pages: &'a [CompilePage],
    listed: HashSet<&'a str>,
    /// Built at the turn's first source read.
    index: Option<PageIndex>,
    control: &'a TurnControl,
    folder_side: &'a dyn FolderSide,
}

impl<'a> VaultFolder<'a> {
    /// `root` is a granted folder, resolved.
    pub(super) fn open(
        root: &std::path::Path,
        pages: &'a [CompilePage],
        control: &'a TurnControl,
        folder_side: &'a dyn FolderSide,
    ) -> Result<Self, String> {
        #[expect(
            clippy::disallowed_methods,
            reason = "`llm` stands below the grants and is handed the granted folder"
        )]
        let vault = VaultRoot::of_real_path(root).map_err(|error| error.to_string())?;
        let pages_root = ScanRoots::new(vault.path().to_path_buf(), vault.path().to_path_buf())
            .map_err(|error| error.to_string())?
            .allow(vault.path(), "vault")
            .map_err(|refused| refused.to_string())?;
        Ok(VaultFolder {
            vault,
            pages_root,
            pages,
            listed: pages.iter().map(|page| page.slug.as_str()).collect(),
            index: None,
            control,
            folder_side,
        })
    }

    /// Asked at every read: the person may take the folder back while a turn runs.
    fn granted(&self) -> Result<(), Unreadable> {
        if self.folder_side.is_granted(self.vault.path()) {
            Ok(())
        } else {
            Err(Unreadable)
        }
    }

    /// The bytes of a raw source, read once. A link, a hidden or credential name and a file over
    /// the size are refused by the read itself, whatever the page listed.
    fn source_bytes(&self, path: &str) -> Result<Vec<u8>, Unreadable> {
        self.granted()?;
        let path = RawSourcePath::parse(path).map_err(|_| Unreadable)?;
        self.vault
            .read_raw_source(&path, FILE_MAX_BYTES)
            .map_err(|_| Unreadable)
    }

    /// A page as one version, or `None` when nothing is at that name. A link, a folder or a pipe at
    /// the name is no page and is refused.
    fn page_text(&self, slug: &str) -> Result<Option<PageSnapshot>, Unreadable> {
        self.granted()?;
        let relative = format!("{slug}.md");
        if names_hidden_or_credential_file(&relative) {
            return Err(Unreadable);
        }
        let parts: Vec<&str> = relative.split('/').collect();
        let parts = PlainParts::new(&parts).map_err(|_| Unreadable)?;
        match self.pages_root.read_repository_file(&parts, FILE_MAX_BYTES) {
            Ok(file) => Ok(Some(PageSnapshot {
                mtime: file.stamp.modified_whole_milliseconds(),
                text: as_web_text(file.bytes),
            })),
            Err(RepositoryFileRefusal::NotFound) => Ok(None),
            Err(_) => Err(Unreadable),
        }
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
        let bytes = self.source_bytes(path)?;
        Ok(SourceFile {
            sha256: sha256_hex(&bytes),
            bytes,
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
        epoch_milliseconds(SystemTime::now())
    }

    fn receipt(&mut self) -> String {
        uuid::Uuid::new_v4().to_string()
    }
}
