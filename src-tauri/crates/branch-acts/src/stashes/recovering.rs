//! What a press that was cut off had set aside, found by the next look. It goes back only into the
//! folder it was taken from: where another branch or commit is checked out by now, a person's old text
//! would stand among files it does not belong to, so it stays in the stash, or in Atlas's folder.

use std::path::Path;

use atlas_contract::{Fetch, Fetches, Halt, wire};
use shown_changes::held_files::readable;

use super::listed;
use super::making::staged_now;
use super::set_aside::{Alone, is_any};
use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::here::{Here, repository_around};
use crate::operations::{SetAsideFound, SetAsideFoundInput};

/// What a press that was cut off had set aside, and where it is now. All files are named from the top
/// of the repository.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct FoundAside {
    /// These are as the person had them again; one that had been deleted is gone again.
    pub(crate) back: Vec<String>,
    /// Something else had their places: they lie in the folder under these names.
    pub(crate) beside: Vec<String>,
    /// Not put back, since another branch or commit is checked out or the disk refused: all that lie in
    /// Atlas's folder under these names, also from an earlier time. Where the list of a press cannot be
    /// read, its files have numbers for names.
    pub(crate) kept: Vec<String>,
    /// Stashes on the list that hold the changes of such a press, whether or not they are in the folder
    /// too. Where nothing is back, beside or kept, only they do.
    pub(crate) stashes: Vec<String>,
}

/// Puts back what is left. `None` where every press was done.
pub(crate) fn recover(top: &Path) -> Result<Option<FoundAside>, BranchActFailure> {
    if !is_any(top) {
        return Ok(None);
    }
    let alone = Alone::enter(top)?;
    let failed = |error: String| BranchActFailure::of(&error);
    let mut found = FoundAside::default();
    let mut is_any_left = false;
    for mut press in alone.presses() {
        let is_on_list = listed(top).map_err(failed)?.contains(&press.stash);
        if !is_on_list {
            press.without_stash();
        }
        if !press.has_something_left() {
            // It was cut off before the first file moved, or once all of them were deleted.
            press.close();
            // One whose list stays is told by the press itself, or each look would tell it again.
            if is_on_list && !press.is_open() {
                is_any_left = true;
                found.stashes.push(press.stash.clone());
                if !press.is_cleared {
                    found.back.extend(all_readable(&press.all_as_before()));
                }
            }
            continue;
        }
        is_any_left = true;
        if is_on_list {
            found.stashes.push(press.stash.clone());
        }
        // It may have been cut off once all was done but the mark.
        let is_done =
            is_on_list && press.has_taken_all() && staged_now(top).map_err(failed)?.is_empty();
        if is_done {
            press.forget();
        } else if Here::read(top).map_err(failed)? == press.here {
            let placed = press.back();
            found.back.extend(all_readable(&placed.back));
            found.beside.extend(all_readable(&placed.beside));
        } else if is_on_list && press.is_all_in_stash() {
            press.forget();
        }
        press.keep();
        press.close();
    }
    found.kept = all_readable(&alone.kept());
    Ok((is_any_left && found != FoundAside::default()).then_some(found))
}

/// The files that Atlas's folder keeps under their own names.
fn kept(top: &Path) -> Result<Vec<String>, BranchActFailure> {
    if !is_any(top) {
        return Ok(Vec::new());
    }
    Ok(all_readable(&Alone::enter(top)?.kept()))
}

fn all_readable(names: &[Vec<u8>]) -> Vec<String> {
    names.iter().map(|name| readable(name)).collect()
}

impl Fetches<SetAsideFound> for BranchActs {
    fn fetch(
        &self,
        input: SetAsideFoundInput,
        _: &atlas_contract::Budget,
    ) -> Result<FoundAside, Halt<<SetAsideFound as Fetch>::Failure>> {
        let found = || {
            let top = repository_around(&input.vault_path)?;
            match recover(&top)? {
                Some(found) => Ok(found),
                None => Ok(FoundAside {
                    kept: kept(&top)?,
                    ..FoundAside::default()
                }),
            }
        };
        found().map_err(Halt::Refused)
    }
}
