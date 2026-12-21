//! A turn's baseline: the concept notes the turn may touch, read twice and hashed at its start, so
//! the write review cards that follow can compare what the agent left against what was there.
//!
//! The page sends each note's slug and its path below the vault; one call reads them all. Every
//! note is read once, then read again, and the two reads must agree on each note's modification
//! time and bytes: equal times alone cannot hide bytes changed in between. A note is read as one
//! stable version (`confined_files`), refused above [`MAX_DOCUMENT_BYTES`], and the scope is
//! refused above [`MAX_TOTAL_BYTES`]. Nothing read here is sent to the agent or kept: the answer
//! goes back to the page, which holds it for the turn.
//!
//! The project's code source is inspected by the page around this call (`tauri-task-baseline.ts`),
//! so its two inspections still bracket both reads.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::{Component, Path, PathBuf};

use confined_files::{VaultRoot, is_credential_name, is_hidden_name, sha256_hex, utf16_order};
use serde::{Deserialize, Serialize};
#[cfg(test)]
use ts_rs::TS;

use crate::vault::scope::canonical_root;

/// The most notes one baseline reads.
pub(crate) const MAX_DOCUMENTS: usize = 1_000;
/// The largest note one baseline reads, in bytes.
pub(crate) const MAX_DOCUMENT_BYTES: u64 = 500_000;
/// The most bytes one baseline reads in one pass.
pub(crate) const MAX_TOTAL_BYTES: u64 = 8 * 1024 * 1024;

/// One note the page asks for: its slug, and its path below the vault as the page listed it.
/// No path when the page lists no file for the slug.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct AskedDocument {
    pub slug: String,
    pub path: Option<String>,
}

/// One note as it was read: its exact text, its modification time in whole milliseconds and the
/// SHA-256 of its bytes, written `sha256:<hex>`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct BaselineDocument {
    pub slug: String,
    pub raw: String,
    #[cfg_attr(test, ts(type = "number"))]
    pub mtime: i64,
    pub content_digest: String,
}

/// Why no baseline was taken. The page shows the same reasons it showed when it read the notes
/// itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "snake_case")]
pub(crate) enum CaptureFailure {
    EmptyScope,
    ScopeTooLarge,
    DocumentMissing,
    DocumentTooLarge,
    TotalTooLarge,
    ReadFailed,
    DocumentChangedDuringCapture,
}

/// `acp_task_baseline_capture`'s answer. `slugs` is the scope as read: trimmed, without repeats
/// and in UTF-16 order, as the page sorted it. A failure says how many notes the failing pass had
/// read and their bytes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum TaskBaselineReply {
    Complete {
        slugs: Vec<String>,
        documents: Vec<BaselineDocument>,
        #[cfg_attr(test, ts(type = "number"))]
        bytes: u64,
        /// `meaning:sha256:<hex>` of the notes' slugs, times and digests, as the page hashed them.
        meaning_basis: String,
    },
    Failed {
        slugs: Vec<String>,
        reason: CaptureFailure,
        #[cfg_attr(test, ts(type = "number"))]
        captured: u32,
        #[cfg_attr(test, ts(type = "number"))]
        bytes: u64,
    },
}

/// Reads the turn's notes under a vault the person granted. An error is a root that is not one
/// (`vault-root-not-granted`, a missing folder); every note-level problem is a `failed` answer.
/// O(the notes' bytes), read twice.
#[tauri::command(async)]
pub(crate) fn acp_task_baseline_capture(
    root_path: String,
    documents: Vec<AskedDocument>,
) -> Result<TaskBaselineReply, String> {
    crate::blocking::in_place(|| capture(&root_path, documents, &|| {}))
}

fn capture(
    root_path: &str,
    asked: Vec<AskedDocument>,
    between_passes: &dyn Fn(),
) -> Result<TaskBaselineReply, String> {
    let scope = Scope::of(asked);
    if let Some(reason) = scope.refusal() {
        return Ok(scope.failed(reason, Progress::default()));
    }
    let Some(paths) = scope.paths() else {
        return Ok(scope.failed(CaptureFailure::DocumentMissing, Progress::default()));
    };
    let vault = VaultRoot::open(&canonical_root(root_path)?).map_err(|err| err.to_string())?;
    let first = match read_pass(&vault, &paths) {
        Ok(pass) => pass,
        Err((reason, progress)) => return Ok(scope.failed(reason, progress)),
    };
    between_passes();
    let second = match read_pass(&vault, &paths) {
        Ok(pass) => pass,
        Err((reason, progress)) => return Ok(scope.failed(reason, progress)),
    };
    let moved = first
        .rows
        .iter()
        .zip(&second.rows)
        .any(|(before, after)| before.mtime != after.mtime || before.digest != after.digest);
    if moved {
        return Ok(scope.failed(
            CaptureFailure::DocumentChangedDuringCapture,
            Progress::default(),
        ));
    }
    let documents: Vec<BaselineDocument> = scope
        .slugs
        .iter()
        .zip(first.rows)
        .map(|(slug, row)| BaselineDocument {
            slug: slug.clone(),
            raw: row.raw,
            mtime: row.mtime,
            content_digest: format!("sha256:{}", row.digest),
        })
        .collect();
    let meaning_basis = meaning_basis(&documents);
    Ok(TaskBaselineReply::Complete {
        slugs: scope.slugs,
        documents,
        bytes: first.bytes,
        meaning_basis,
    })
}

/// The asked notes by slug, without blanks or repeats, in UTF-16 order. A repeated slug keeps the
/// first path the page gave it. O(n log n) in the notes asked for.
struct Scope {
    slugs: Vec<String>,
    paths: Vec<Option<String>>,
}

impl Scope {
    fn of(asked: Vec<AskedDocument>) -> Self {
        let mut rows: Vec<(String, Option<String>)> = asked
            .into_iter()
            .filter_map(|document| {
                let slug = document.slug.trim();
                (!slug.is_empty()).then(|| (slug.to_string(), document.path))
            })
            .collect();
        // Stable, so the first path a repeated slug was given stays first.
        rows.sort_by(|left, right| utf16_order(&left.0, &right.0));
        rows.dedup_by(|later, earlier| later.0 == earlier.0);
        let (slugs, paths) = rows.into_iter().unzip();
        Self { slugs, paths }
    }

    fn refusal(&self) -> Option<CaptureFailure> {
        if self.slugs.is_empty() {
            Some(CaptureFailure::EmptyScope)
        } else if self.slugs.len() > MAX_DOCUMENTS {
            Some(CaptureFailure::ScopeTooLarge)
        } else {
            None
        }
    }

    /// Each note's path, or `None` when one note has none.
    fn paths(&self) -> Option<Vec<&str>> {
        self.paths.iter().map(Option::as_deref).collect()
    }

    fn failed(&self, reason: CaptureFailure, progress: Progress) -> TaskBaselineReply {
        TaskBaselineReply::Failed {
            slugs: self.slugs.clone(),
            reason,
            captured: progress.captured,
            bytes: progress.bytes,
        }
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
struct Progress {
    captured: u32,
    bytes: u64,
}

struct ReadRow {
    raw: String,
    mtime: i64,
    digest: String,
}

struct Pass {
    rows: Vec<ReadRow>,
    bytes: u64,
}

/// Every note once, in order. Stops at the first note that cannot be read whole.
fn read_pass(vault: &VaultRoot, paths: &[&str]) -> Result<Pass, (CaptureFailure, Progress)> {
    let mut rows = Vec::with_capacity(paths.len());
    let mut bytes = 0_u64;
    for path in paths {
        let progress = Progress {
            captured: u32::try_from(rows.len()).unwrap_or(u32::MAX),
            bytes,
        };
        let row = read_note(vault, path, bytes).map_err(|reason| (reason, progress))?;
        bytes += row.1;
        rows.push(row.0);
    }
    Ok(Pass { rows, bytes })
}

/// One note as one stable version, and its size. `before` is what the pass has read so far.
fn read_note(vault: &VaultRoot, path: &str, before: u64) -> Result<(ReadRow, u64), CaptureFailure> {
    let relative = visible_markdown_path(path).ok_or(CaptureFailure::ReadFailed)?;
    let file = vault
        .confined_file(&relative)
        .ok_or(CaptureFailure::ReadFailed)?;
    // The stamp refuses a note too large before a byte of it is read.
    let stamp = file
        .stamp()
        .ok()
        .flatten()
        .ok_or(CaptureFailure::ReadFailed)?;
    check_size(stamp.size(), before)?;
    let snapshot = file
        .read_snapshot()
        .ok()
        .flatten()
        .ok_or(CaptureFailure::ReadFailed)?;
    let size = snapshot.bytes.len() as u64;
    check_size(size, before)?;
    let digest = sha256_hex(&snapshot.bytes);
    // Strict UTF-8 that keeps a byte-order mark: the text must give back every byte it came from.
    let raw = String::from_utf8(snapshot.bytes).map_err(|_| CaptureFailure::ReadFailed)?;
    let mtime = i64::try_from(snapshot.stamp.modified_whole_milliseconds())
        .map_err(|_| CaptureFailure::ReadFailed)?;
    Ok((ReadRow { raw, mtime, digest }, size))
}

fn check_size(size: u64, before: u64) -> Result<(), CaptureFailure> {
    if size > MAX_DOCUMENT_BYTES {
        Err(CaptureFailure::DocumentTooLarge)
    } else if before + size > MAX_TOTAL_BYTES {
        Err(CaptureFailure::TotalTooLarge)
    } else {
        Ok(())
    }
}

/// `path` below the vault when it names a Markdown note outside every hidden folder and is no
/// credential name; a baseline reads concept notes and nothing else.
fn visible_markdown_path(path: &str) -> Option<PathBuf> {
    let mut relative = PathBuf::new();
    for component in Path::new(path).components() {
        match component {
            Component::Normal(part) => {
                let name = part.to_str()?;
                if is_hidden_name(name) || is_credential_name(name) {
                    return None;
                }
                relative.push(part);
            }
            Component::CurDir => {}
            Component::Prefix(_) | Component::RootDir | Component::ParentDir => return None,
        }
    }
    relative
        .extension()
        .is_some_and(|extension| extension == "md")
        .then_some(relative)
}

/// The note set's identity, as the page wrote it: the SHA-256 of
/// `JSON.stringify([{ slug, mtime, contentDigest }, ...])`. `serde_json` escapes a string as
/// `JSON.stringify` does (`\"`, `\\`, the short escapes and `\u00xx` for other control
/// characters) and writes an integer as JavaScript does.
fn meaning_basis(documents: &[BaselineDocument]) -> String {
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Basis<'a> {
        slug: &'a str,
        mtime: i64,
        content_digest: &'a str,
    }
    let rows: Vec<Basis<'_>> = documents
        .iter()
        .map(|document| Basis {
            slug: &document.slug,
            mtime: document.mtime,
            content_digest: &document.content_digest,
        })
        .collect();
    let json = serde_json::to_vec(&rows).unwrap_or_default();
    format!("meaning:sha256:{}", sha256_hex(&json))
}

#[cfg(test)]
#[path = "task_baseline/tests.rs"]
mod tests;

#[cfg(test)]
#[path = "task_baseline/bindings_tests.rs"]
mod bindings_tests;
