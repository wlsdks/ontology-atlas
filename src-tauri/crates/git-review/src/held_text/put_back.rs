//! Writing held texts back into their files.

use std::path::Path;
use std::sync::Arc;

use act_door::Turn;

use super::aside::{Aside, Ready, is_free, on_another_disk};
use super::{Act, GitPutBackAnswer, HeldFile, Left, Standing, store};
use atlas_contract::coded_error::coded;

/// What one file needs, out of the store so that nothing waits for the disk.
struct Wanted {
    number: u32,
    path: String,
    was: Arc<Standing>,
    left: Left,
    is_withheld: bool,
    can_copy: bool,
    is_unstaged: bool,
}

impl Wanted {
    fn of(file: &HeldFile) -> Self {
        Self {
            number: file.number,
            path: file.path.clone(),
            was: Arc::clone(&file.was),
            left: file.left.clone(),
            is_withheld: file.is_withheld,
            can_copy: file.text().is_some(),
            is_unstaged: file.is_unstaged,
        }
    }
}

/// `number` is a file's or an act's. Each file is let go once it is back, so one that fails leaves
/// the rest held.
pub(super) fn put_back(
    turn: &Turn,
    repo_root: &Path,
    number: u32,
) -> Result<GitPutBackAnswer, String> {
    let wanted: Vec<Wanted> = {
        let store = store();
        let here = store.acts.iter().filter(|held| held.repo_root == repo_root);
        here.flat_map(|held| held.files.iter().map(move |file| (held.number, file)))
            .filter(|(act, file)| *act == number || file.number == number)
            .map(|(_, file)| Wanted::of(file))
            .collect()
    };
    if wanted.is_empty() {
        return Ok(GitPutBackAnswer::Gone);
    }
    let unstaged = wanted.iter().any(|file| file.is_unstaged);
    let mut changed = Vec::new();
    for file in wanted {
        if write(turn, repo_root, &file)? {
            let_go(file.number);
        } else {
            changed.push(file);
        }
    }
    if changed.is_empty() {
        return Ok(GitPutBackAnswer::Back { unstaged });
    }
    Ok(GitPutBackAnswer::ChangedSince {
        withheld: changed.iter().any(|file| file.is_withheld),
        can_copy: changed.iter().all(|file| file.can_copy),
        paths: changed.into_iter().map(|file| file.path).collect(),
    })
}

fn let_go(number: u32) {
    let mut store = store();
    let mut bytes = 0;
    for held in &mut store.acts {
        held.files.retain(|file| {
            let is_kept = file.number != number;
            if !is_kept {
                bytes += file.was.held_bytes();
            }
            is_kept
        });
    }
    store.acts.retain(|held| !held.files.is_empty());
    store.bytes -= bytes;
}

/// Whether the file is back: not when its place holds what the act did not leave there.
fn write(turn: &Turn, repo_root: &Path, file: &Wanted) -> Result<bool, String> {
    let failed =
        |error: std::io::Error| coded("git-put-back-failed", format!("{}: {error}", file.path));
    let place = repo_root.join(&file.path);
    let now = Left::read(repo_root, &file.path);
    if now == Left::Nothing {
        if !is_free(repo_root, &file.path) {
            return Ok(false);
        }
        return match Ready::beside(&place, &file.was).map_err(failed)? {
            Some(ready) => is_placed(ready.place(&place)).map_err(failed),
            None => Ok(true),
        };
    }
    if !file.left.is_still(&now) {
        return Ok(false);
    }
    let ready = Ready::beside(&place, &file.was).map_err(failed)?;
    let replaced = Aside::take(turn, repo_root, &file.path, Act::Discard)
        .map_err(|error| on_another_disk(&error).unwrap_or_else(|| failed(error)))?;
    if !file.left.is_still(&replaced.standing()) {
        replaced.give_back()?;
        return Ok(false);
    }
    if let Some(ready) = ready
        && !is_placed(ready.place(&place)).map_err(failed)?
    {
        // What the act left is in Git, or in what replaced it.
        replaced.throw_away();
        return Ok(false);
    }
    replaced.throw_away();
    Ok(true)
}

/// A file that appeared at the place in the last moment is somebody's.
fn is_placed(placed: std::io::Result<()>) -> std::io::Result<bool> {
    match placed {
        Ok(()) => Ok(true),
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(error) => Err(error),
    }
}
