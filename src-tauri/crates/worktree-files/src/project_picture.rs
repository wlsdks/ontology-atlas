//! The picture a project has of itself: the icon it ships, looked for in the few places a project keeps
//! one. No folder is listed, so a project of any size costs the same.

use std::path::Path;

use atlas_contract::wire;
use base64::Engine as _;
use base64::prelude::BASE64_STANDARD;
use confined_files::{PlainParts, ProbeFolder};

/// By how well each does as a small square: a drawing, then the large pictures, then a browser's.
const NAMES: [&str; 8] = [
    "icon.svg",
    "favicon.svg",
    "apple-touch-icon.png",
    "icon.png",
    "icon-192.png",
    "icon-512.png",
    "favicon.png",
    "favicon.ico",
];
/// Below the project's folder, as frameworks lay them out; the first is the folder itself.
const FOLDERS: [&[&str]; 10] = [
    &[],
    &["public"],
    &["app"],
    &["src", "app"],
    &["static"],
    &["site"],
    &["assets"],
    &["src", "assets"],
    &["src-tauri", "icons"],
    &["resources"],
];
/// An icon is a few kilobytes, a large one some hundred; a longer file is passed over.
const LONGEST: u64 = 1024 * 1024;

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PictureKind {
    Svg,
    Png,
    Ico,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ProjectPicture {
    pub(crate) kind: PictureKind,
    /// The file as it is.
    pub(crate) base64: String,
}

/// The best one that is there and is what its name says. At most `NAMES` × `FOLDERS` looks at a name, and one file
/// opened but where a better one turns out to be no picture.
pub(crate) fn picture_of(project: &Path) -> Option<ProjectPicture> {
    let folder = ProbeFolder::open(project).ok()?;
    NAMES
        .iter()
        .find_map(|name| FOLDERS.iter().find_map(|at| read(&folder, at, name)))
}

fn read(folder: &ProbeFolder, parts: &[&str], name: &str) -> Option<ProjectPicture> {
    let parts: Vec<&str> = parts.iter().copied().chain([name]).collect();
    let relative = parts.join("/");
    if !folder.has_file(&relative) || folder.is_only_in_the_cloud(&relative) {
        return None;
    }
    let parts = PlainParts::new(&parts).ok()?;
    let file = folder.read_judged_file(&parts, LONGEST, &|_| false).ok()?;
    Some(ProjectPicture {
        kind: kind_of(&file.bytes)?,
        base64: BASE64_STANDARD.encode(&file.bytes),
    })
}

/// By what the file holds, never by its name: a page is told what it draws.
fn kind_of(bytes: &[u8]) -> Option<PictureKind> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some(PictureKind::Png);
    }
    if bytes.starts_with(&[0, 0, 1, 0]) {
        return Some(PictureKind::Ico);
    }
    let text = std::str::from_utf8(bytes).ok()?;
    text.contains("<svg").then_some(PictureKind::Svg)
}

#[cfg(test)]
mod tests;
