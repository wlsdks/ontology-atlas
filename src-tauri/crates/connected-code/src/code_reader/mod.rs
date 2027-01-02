//! A bounded window of one file inside the vault's one connected code folder, read for a person
//! checking what a concept's cited lines say. The page sends only a repository-relative path and a
//! line; every call re-derives the root from the vault's recorded binding and checks the request
//! and its link target.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

pub mod linked_file;
pub mod refusal;
#[cfg(test)]
mod tests;
mod window;

use crate::harness_source::{CodeFolder, NotThere, Place, authorized_source_root, relative_text};
use refusal::path_refusal;
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::time::UNIX_EPOCH;

pub(crate) const NOT_CONNECTED: &str = "code-reader-not-connected";
pub(crate) const ACCESS_LOST: &str = "code-reader-access-lost";
pub(crate) const GONE: &str = "code-reader-gone";
pub const SECRET: &str = "code-reader-secret";
pub const OUTSIDE: &str = "code-reader-outside";
pub const HIDDEN: &str = "code-reader-hidden";
/// A link stands at the name or on the way to it, and links are not followed on this system.
pub(crate) const LINK: &str = "code-reader-link";
pub(crate) const IN_THE_CLOUD: &str = "code-reader-in-the-cloud";
/// The system gave no answer, or refused one.
pub(crate) const UNREADABLE: &str = "code-reader-unreadable";
pub(crate) const TOO_LARGE: &str = "code-reader-too-large";
pub(crate) const NOT_TEXT: &str = "code-reader-not-text";

/// A file of exactly this size is still read by window; one byte more is refused.
const CODE_FILE_MAX_BYTES: u64 = 2 * 1024 * 1024;
const BINDINGS_FILE: &str = ".ontology-atlas/project-sources.json";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeWindow {
    lines: Vec<String>,
    first_line: u32,
    total_lines: u32,
    /// The one line shown only up to the byte bound, when the window cut a line short.
    cut_line: Option<u32>,
    last_modified: u64,
    bytes: u64,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodeFileStamp {
    last_modified: u64,
    bytes: u64,
}

/// The project slug of the vault's only binding; none when there are zero or several.
fn only_bound_project(sidecar: &str) -> Option<String> {
    let data: serde_json::Value = serde_json::from_str(sidecar).ok()?;
    let bindings = data.get("bindings")?.as_array()?;
    let [binding] = bindings.as_slice() else {
        return None;
    };
    binding.get("projectSlug")?.as_str().map(str::to_string)
}

fn connected_code(vault_path: &str) -> Result<CodeFolder, String> {
    let vault =
        granted_vault::GrantedVault::named(vault_path).map_err(|_| ACCESS_LOST.to_string())?;
    let sidecar = vault
        .read_text(Path::new(BINDINGS_FILE))
        .map_err(|_| NOT_CONNECTED.to_string())?;
    let project = only_bound_project(&sidecar).ok_or(NOT_CONNECTED)?;
    let root = authorized_source_root(vault_path, &project).map_err(|code| {
        match code.as_str() {
            "harness-binding-invalid" | "harness-binding-ambiguous" => NOT_CONNECTED,
            "harness-source-root-hidden" => HIDDEN,
            "harness-source-unavailable" => UNREADABLE,
            _ => ACCESS_LOST,
        }
        .to_string()
    })?;
    CodeFolder::open(&root).map_err(|code| {
        if code == "harness-source-missing" {
            ACCESS_LOST
        } else {
            UNREADABLE
        }
        .to_string()
    })
}

/// A missing path is gone unless a link on it points nowhere: an answer that differed by whether
/// a link's target exists would tell the page what lies outside the folder.
fn missing_answer(folder: &CodeFolder, requested: &Path) -> &'static str {
    if folder.is_behind_a_link(requested) {
        OUTSIDE
    } else {
        GONE
    }
}

/// Where the path leads inside the folder, refused by the same rule as the request so a link or a short
/// name cannot reach a name the request could not.
fn resolve_inside(folder: &CodeFolder, relative_path: &str) -> Result<Place, String> {
    if let Some(refusal) = path_refusal(relative_path) {
        return Err(refusal.into());
    }
    let requested =
        granted_vault::normalize_relative_path(relative_path).map_err(|_| OUTSIDE.to_string())?;
    let place = folder.place(&requested).map_err(|not_there| {
        match not_there {
            NotThere::Missing => missing_answer(folder, &requested),
            NotThere::Link => LINK,
            NotThere::InTheCloud => IN_THE_CLOUD,
            NotThere::Changed => GONE,
            NotThere::Outside => OUTSIDE,
            // Where a link may have led there, the failure is one of a place outside.
            NotThere::Failed(_) if cfg!(unix) => OUTSIDE,
            NotThere::Failed(_) => UNREADABLE,
        }
        .to_string()
    })?;
    let target = relative_text(place.relative()).ok_or(OUTSIDE)?;
    if let Some(refusal) = path_refusal(&target) {
        return Err(refusal.into());
    }
    Ok(place)
}

fn open_checked(place: &Place) -> Result<(fs::File, fs::Metadata), String> {
    let file = place.open().map_err(|code| {
        if code == "harness-path-changed" {
            GONE
        } else {
            UNREADABLE
        }
        .to_string()
    })?;
    let metadata = file.metadata().map_err(|_| UNREADABLE.to_string())?;
    if !metadata.is_file() {
        return Err(NOT_TEXT.into());
    }
    if metadata.len() > CODE_FILE_MAX_BYTES {
        return Err(TOO_LARGE.into());
    }
    Ok((file, metadata))
}

fn modified_ms(metadata: &fs::Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |elapsed| {
            u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX)
        })
}

/// The error never carries file content.
fn read_window(
    folder: &CodeFolder,
    relative_path: &str,
    first_line: u32,
    line_count: u32,
) -> Result<CodeWindow, String> {
    let place = resolve_inside(folder, relative_path)?;
    let (file, metadata) = open_checked(&place)?;
    let mut bytes = Vec::new();
    file.take(CODE_FILE_MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| UNREADABLE.to_string())?;
    if bytes.len() as u64 > CODE_FILE_MAX_BYTES {
        return Err(TOO_LARGE.into());
    }
    if bytes.contains(&0) {
        return Err(NOT_TEXT.into());
    }
    let text = String::from_utf8(bytes).map_err(|_| NOT_TEXT.to_string())?;
    let mut window = window::window_of(&text, first_line, line_count);
    for line in &mut window.lines {
        if let Some(masked) = secret_text::without_secrets(line) {
            *line = masked;
        }
    }
    Ok(CodeWindow {
        lines: window.lines,
        first_line: window.first_line,
        total_lines: window.total_lines,
        cut_line: window.cut_line,
        last_modified: modified_ms(&metadata),
        bytes: text.len() as u64,
    })
}

fn stamp(folder: &CodeFolder, relative_path: &str) -> Result<CodeFileStamp, String> {
    let place = resolve_inside(folder, relative_path)?;
    let (_, metadata) = open_checked(&place)?;
    Ok(CodeFileStamp {
        last_modified: modified_ms(&metadata),
        bytes: metadata.len(),
    })
}

#[tauri::command(async)]
pub fn read_code_window(
    vault_path: String,
    relative_path: String,
    first_line: u32,
    line_count: u32,
) -> Result<CodeWindow, String> {
    actor_kit::blocking::in_place(|| {
        let folder = connected_code(&vault_path)?;
        read_window(&folder, &relative_path, first_line, line_count)
    })
}

/// Size and time only, so a check while the reader is open reads no content.
#[tauri::command(async)]
pub fn code_file_stamp(vault_path: String, relative_path: String) -> Result<CodeFileStamp, String> {
    actor_kit::blocking::in_place(|| {
        let folder = connected_code(&vault_path)?;
        stamp(&folder, &relative_path)
    })
}
