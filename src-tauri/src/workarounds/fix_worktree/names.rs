//! The names a fix takes: its branch `atlas/fix-<shape>-<place-slug>`, the leaf folder named after
//! it, and the folder that holds one repository's fixes, `<repo-name>-<hash8>`.

use std::path::Path;

use sha2::{Digest, Sha256};

use super::failed;

/// Every branch Atlas makes for a fix starts here, and Atlas deletes no other branch.
pub(super) const BRANCH_PREFIX: &str = "atlas/fix-";
/// The part of a branch name its leaf folder drops.
const BRANCH_FOLDER: &str = "atlas/";
/// Long enough to tell folders apart, short enough that a branch name stays readable.
const PLACE_SLUG_CHARS: usize = 48;
const REPO_NAME_CHARS: usize = 32;

/// The branch a new fix for `shape` at `place_id` would take, before a collision suffix. The
/// report names each place's shapes with it too, so the page shows the name a start makes.
pub(crate) fn fix_branch(shape: &str, place_id: &str) -> Result<String, String> {
    let shape_known = workaround_count::shapes().iter().any(|row| row.id == shape);
    if !shape_known || !shape.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
        return Err(failed("unknown-shape"));
    }
    if place_id.chars().any(char::is_control) {
        return Err(failed("unknown-place"));
    }
    let place = if let Some(folder) = place_id.strip_prefix("folder:") {
        slug(folder, PLACE_SLUG_CHARS, "root")
    } else if let Some(concept) = place_id.strip_prefix("concept:") {
        slug(concept, PLACE_SLUG_CHARS, "place")
    } else {
        return Err(failed("unknown-place"));
    };
    Ok(format!("{BRANCH_PREFIX}{shape}-{place}"))
}

/// The `n`th name tried for a branch: the name itself, then `-2`, `-3` and on.
pub(super) fn numbered(branch: &str, n: u32) -> String {
    if n <= 1 {
        branch.to_string()
    } else {
        format!("{branch}-{n}")
    }
}

/// Whether `branch` is a name Atlas could have made for a fix: the prefix, then only ASCII
/// letters, digits and `-`. Anything else is refused before Git is asked to delete it.
pub(super) fn is_fix_branch(branch: &str) -> bool {
    branch.strip_prefix(BRANCH_PREFIX).is_some_and(|rest| {
        !rest.is_empty()
            && rest
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    })
}

/// The worktree's folder name: the branch without `atlas/`.
pub(super) fn leaf(branch: &str) -> &str {
    branch.strip_prefix(BRANCH_FOLDER).unwrap_or(branch)
}

/// The folder that holds one repository's fixes: its folder name, readable, and the first eight
/// hex digits of its path's SHA-256, so two repositories of one name never share it.
pub(super) fn group_name(repo_root: &Path) -> String {
    let name = repo_root
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let digest = Sha256::digest(repo_root.as_os_str().as_encoded_bytes());
    let hash8 = crate::lower_hex::lower_hex(digest.get(..4).unwrap_or_default());
    format!("{}-{hash8}", slug(&name, REPO_NAME_CHARS, "repository"))
}

/// Lower-case ASCII letters and digits, every other run of characters one `-`, at most `max`
/// characters, `empty` when nothing is left. Lower case keeps two names apart on a file system
/// that ignores case.
fn slug(text: &str, max: usize, empty: &str) -> String {
    let mut out = String::new();
    for character in text.chars() {
        if character.is_ascii_alphanumeric() {
            out.push(character.to_ascii_lowercase());
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    out.truncate(max);
    let trimmed = out.trim_end_matches('-');
    if trimmed.is_empty() {
        empty.to_string()
    } else {
        trimmed.to_string()
    }
}
