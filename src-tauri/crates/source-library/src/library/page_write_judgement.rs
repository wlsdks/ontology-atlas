//! `wiki_judge_page_write`: an agent's write to a wiki page judged on the text it would leave,
//! before the permission card asks or the app allows it unasked. The page, the raw sources and the
//! concepts are read from the granted folder at the request (`wiki_pages::judge_page_write` asks
//! only for what the page needs); a library pass sends its own view of the page and sources instead.
//! Documents are read through a `DocumentCache` kept per folder, so a repeat request looks at each
//! file's stamp and reads only what changed. The TypeScript copy of these types is generated
//! (`page_write_judgement/bindings_tests.rs`).

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use confined_files::{VaultRoot, composed_name};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
#[cfg(test)]
use ts_rs::TS;
use vault_document::{Document, DocumentCache, LoadedVault};
use wiki_pages::{
    ConceptRecord, PageFolder, PageNow, PageWriteVerdict, ToolWrite, is_wiki_furniture_slug,
    judge_page_write, round_text, wiki_page_path_of,
};

use granted_vault::GrantedVault;

/// Folders whose documents are kept between requests: the open one and the one before it.
const KEPT_FOLDERS: usize = 2;

/// What a permission request asks to write, and where.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct PageWriteRequest {
    /// The open folder, absolute; it must be a granted vault.
    pub root_path: String,
    /// The file the tool writes, absolute.
    pub file_path: Option<String>,
    pub tool_kind: Option<String>,
    /// The tool's input: `content`, or `old_string`, `new_string` and `replace_all`.
    #[cfg_attr(test, ts(type = "Record<string, unknown>"))]
    pub raw_input: Map<String, Value>,
    /// A pass's own view of the folder, used instead of the disk; absent, the disk is read.
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub held: Option<HeldPageView>,
}

/// The page and the raw sources as a library pass knows them: what it read at its start with
/// what it has allowed since, which may not have reached the disk yet.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct HeldPageView {
    /// The page's text, `null` for a page the pass does not hold.
    pub page: Option<String>,
    pub sources: Vec<String>,
}

/// Why a page write could not be judged. The command fails with the code alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PageJudgementError {
    /// The folder is not a vault the person granted.
    VaultRootNotGranted,
    /// The file lies in a folder the disk keeps apart from `wiki/`, whose name differs only in letter
    /// case, so the write is no wiki page's.
    NotTheWikiFolder,
    /// The page is there and could not be read as text.
    PageUnreadable,
    /// The folder's documents could not be listed.
    FolderUnreadable,
}

impl PageJudgementError {
    fn code(self) -> &'static str {
        match self {
            Self::VaultRootNotGranted => "vault-root-not-granted",
            Self::NotTheWikiFolder => "not-the-wiki-folder",
            Self::PageUnreadable => "page-unreadable",
            Self::FolderUnreadable => "folder-unreadable",
        }
    }
}

#[tauri::command]
pub async fn wiki_judge_page_write(
    request: PageWriteRequest,
) -> Result<Option<PageWriteVerdict>, String> {
    granted_vault::blocking::run_blocking(move || {
        judge(&request).map_err(|error| error.code().to_string())
    })
    .await
}

/// The verdict, or `None` for a read, a path that names no wiki page, a folder the disk cannot tell
/// from `wiki/`, or a write whose text cannot be known.
pub(crate) fn judge(
    request: &PageWriteRequest,
) -> Result<Option<PageWriteVerdict>, PageJudgementError> {
    if request.tool_kind.as_deref() == Some("read") {
        return Ok(None);
    }
    let Some(path) = request
        .file_path
        .as_deref()
        .and_then(|file| wiki_page_path_of(file, &request.root_path))
    else {
        return Ok(None);
    };
    let root = GrantedVault::named(&request.root_path)
        .map_err(|_| PageJudgementError::VaultRootNotGranted)?;
    let vault = root
        .open()
        .map_err(|_| PageJudgementError::FolderUnreadable)?;
    let write = tool_write(&request.raw_input);
    let now = match &request.held {
        Some(held) => PageNow::Held(held.page.clone()),
        None => PageNow::InFolder,
    };
    let mut folder = DiskFolder {
        vault: &vault,
        root: &root,
        held_sources: request.held.as_ref().map(|held| held.sources.as_slice()),
    };
    match path.is_in_wiki(&mut folder) {
        Some(true) => judge_page_write(&path.page, &write, now, &mut folder),
        Some(false) => Err(PageJudgementError::NotTheWikiFolder),
        None => Ok(None),
    }
}

/// The one thing a page may lack: a concept it names that has gone since is not the round's to mend.
const OF_THE_WRITER: &str = "describes-target-missing";

/// Whether a round may leave `left` as `page`, where `now` stands: a draft that fits the wiki, on a page
/// that is no saved answer, no log and no concept.
pub fn a_round_may_leave(root_path: &str, page: &str, now: Option<&str>, left: &str) -> bool {
    let slug = page.strip_suffix(".md").unwrap_or(page).to_lowercase();
    let is_kept_apart = slug.starts_with("wiki/answers/")
        || slug.starts_with("wiki/_")
        || is_wiki_furniture_slug(&slug)
        || now.is_some_and(|now| round_text(now, None).declares_kind);
    if is_kept_apart {
        return false;
    }
    let file = Path::new(root_path).join(page);
    let asked = PageWriteRequest {
        root_path: root_path.to_owned(),
        file_path: Some(file.to_string_lossy().into_owned()),
        tool_kind: Some("edit".into()),
        raw_input: Map::from_iter([("content".to_owned(), left.into())]),
        held: None,
    };
    let Ok(Some(verdict)) = judge(&asked) else {
        return false;
    };
    let fits = verdict.ok
        || (!verdict.problems.is_empty()
            && verdict.problems.iter().all(|one| one.code == OF_THE_WRITER));
    fits && round_text(left, now).problem.is_none()
}

/// Whether a source says from which address of a service it was copied.
pub fn is_from_a_service(text: &str) -> bool {
    let source = Document::from_text(&text.replace("\r\n", "\n"));
    source.frontmatter().text("source_url").is_some()
}

/// A key whose value is not text is absent, and only `true` replaces every match.
fn tool_write(input: &Map<String, Value>) -> ToolWrite<'_> {
    let text = |key: &str| input.get(key).and_then(Value::as_str);
    ToolWrite {
        content: text("content"),
        old_string: text("old_string"),
        new_string: text("new_string"),
        replace_all: input.get("replace_all") == Some(&Value::Bool(true)),
    }
}

/// What tells one folder on disk from another, whatever its name is spelled like.
#[cfg(unix)]
fn folder_identity(path: &Path) -> io::Result<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    let found = std::fs::metadata(path)?;
    Ok((found.dev(), found.ino()))
}

/// The path in the disk's own spelling.
#[cfg(not(unix))]
fn folder_identity(path: &Path) -> io::Result<PathBuf> {
    confined_files::verbatim::canonicalize(path)
}

struct DiskFolder<'a> {
    vault: &'a VaultRoot,
    root: &'a Path,
    held_sources: Option<&'a [String]>,
}

impl PageFolder for DiskFolder<'_> {
    type Error = PageJudgementError;

    fn is_one_folder(&mut self, name: &str, other: &str) -> Option<bool> {
        let one = folder_identity(&self.root.join(name));
        let two = folder_identity(&self.root.join(other));
        match (one, two) {
            (Ok(one), Ok(two)) => Some(one == two),
            // One name opens a folder and the other nothing, so the disk tells them apart.
            (Ok(_), Err(error)) | (Err(error), Ok(_)) => {
                (error.kind() == io::ErrorKind::NotFound).then_some(false)
            }
            (Err(_), Err(_)) => None,
        }
    }

    fn page_text(&mut self, path: &str) -> Result<Option<String>, Self::Error> {
        let file = self
            .vault
            .confined_file(Path::new(path))
            .ok_or(PageJudgementError::PageUnreadable)?;
        match file.read_snapshot() {
            Ok(Some(snapshot)) => String::from_utf8(snapshot.bytes)
                .map(Some)
                .map_err(|_| PageJudgementError::PageUnreadable),
            Ok(None) => Ok(None),
            Err(_) => Err(PageJudgementError::PageUnreadable),
        }
    }

    fn source_paths(&mut self) -> Result<Option<HashSet<String>>, Self::Error> {
        let Some(held) = self.held_sources else {
            let whole = self.vault.raw_source_paths().whole();
            return Ok(whole.map(HashSet::from_iter));
        };
        let held = held.iter().map(|path| composed_name(path).into_owned());
        Ok(Some(held.collect()))
    }

    fn concepts(&mut self) -> Result<Vec<ConceptRecord>, Self::Error> {
        let cache = kept_documents(self.root);
        let (loaded, _unreadable) = LoadedVault::load_readable(self.vault, &cache)
            .map_err(|_| PageJudgementError::FolderUnreadable)?;
        Ok(loaded
            .documents()
            .iter()
            .map(|document| ConceptRecord {
                slug: document.slug().to_string(),
                kind: document.frontmatter().text("kind").map(str::to_string),
                alias: document.frontmatter().text("slug").map(str::to_string),
            })
            .collect())
    }
}

/// Each kept folder with its documents, newest last.
type KeptFolders = Mutex<Vec<(PathBuf, Arc<DocumentCache>)>>;

/// The documents kept for `root`; the oldest folder is dropped past `KEPT_FOLDERS`.
fn kept_documents(root: &Path) -> Arc<DocumentCache> {
    static KEPT: OnceLock<KeptFolders> = OnceLock::new();
    let mut kept = KEPT
        .get_or_init(Mutex::default)
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    let cache = match kept.iter().position(|(held, _)| held == root) {
        Some(at) => kept.remove(at).1,
        None => Arc::new(DocumentCache::new()),
    };
    kept.push((root.to_path_buf(), Arc::clone(&cache)));
    if kept.len() > KEPT_FOLDERS {
        kept.remove(0);
    }
    cache
}

#[cfg(test)]
mod bindings_tests;
#[cfg(test)]
mod tests;
