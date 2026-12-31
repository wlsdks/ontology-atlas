//! Whether Git could give a text back.

use std::ffi::OsString;
use std::path::Path;
use std::time::Duration;

use task_changes::{Git, Limits};

/// Whether the newest commit of the branch in `folder` has the file at `path`, from `folder`, with this `text`.
/// Git reads no file of the disk, so none of its filters starts. `None` where it does not say.
#[must_use]
pub fn is_in_newest_commit(
    environment: Vec<(OsString, OsString)>,
    folder: &Path,
    path: &str,
    text: &[u8],
    time: Duration,
) -> Option<bool> {
    let limits = Limits {
        each_run: time,
        whole_question: time,
        ..Limits::default()
    };
    let git = Git::new(environment, limits);
    let asked = ["ls-tree", "-z", "HEAD", "--", path];
    let listed = git.printed(folder, &asked, None).ok()?;
    let listed = String::from_utf8(listed).ok()?;
    let Some((facts, _)) = listed.split_once('\t') else {
        return Some(false);
    };
    let kept = facts.split_ascii_whitespace().nth(2)?;
    let is_kept = |text: &[u8]| {
        let asked = ["hash-object", "--no-filters", "--stdin"];
        let id = git.printed(folder, &asked, Some(text)).ok()?;
        Some(id.trim_ascii_end() == kept.as_bytes())
    };
    // A checkout can write each line end as two letters where the commit has one.
    Some(is_kept(text)? || (text.contains(&b'\r') && is_kept(&with_plain_ends(text))?))
}

fn with_plain_ends(text: &[u8]) -> Vec<u8> {
    let mut plain = Vec::with_capacity(text.len());
    let mut letters = text.iter().copied().peekable();
    while let Some(letter) = letters.next() {
        if letter != b'\r' || letters.peek() != Some(&b'\n') {
            plain.push(letter);
        }
    }
    plain
}
