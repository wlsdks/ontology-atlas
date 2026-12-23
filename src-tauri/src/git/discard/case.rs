//! What Discard would do with one file as it stands now, or why it does not.

use std::path::Path;

use hardened_git::{Filtered, OperationInProgress};
use serde::{Deserialize, Serialize};

use crate::coded_error::coded;
use crate::git::document::withheld::{GuardedChange, is_secret_name};
use crate::git::held_files::HeldFiles;
use crate::git::held_text::{MOST_HELD, has_room, is_free};
use crate::git::repository_files::{
    AS_SPELLED, ChangedFile, Difference, How, Judged, Listing, Mode, NoTick, OnDisk, Staged, judge,
    look_at, printed,
};
use crate::git::runner::{filtered_files, hardened_repository};

/// The row the page shows.
pub(super) struct Asked {
    pub(super) path: String,
    pub(super) old_path: Option<String>,
    pub(super) stamp: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Goes {
    /// The last commit's version takes its place.
    LastCommit,
    /// The file is new and goes to the Trash.
    Trash,
    /// The old name comes back and the new file goes to the Trash.
    Both,
}

/// Where a text goes that cannot be held.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Instead {
    Trash,
}

/// The word the answer has for a [`Reason`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct Why(pub(super) Reason);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub(in super::super) enum Reason {
    Discard(Refusal),
    /// The reason the file has no tick, where it also keeps it from being written.
    NoTick(NoTick),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(in super::super) enum Refusal {
    /// The staged text is neither the one on disk nor the last commit's, and one of them would go.
    StagedApart,
    /// Git was stopped in the middle of something.
    Operation,
    /// Another file or folder stands where the last commit's version would be written.
    NameTaken,
}

pub(super) enum Case {
    Changed,
    Refused(Why),
    Open(Box<Open>),
}

/// A file that can be discarded.
pub(super) struct Open {
    pub(super) file: ChangedFile,
    /// The last commit, `None` before the first.
    pub(super) head: Option<String>,
    pub(super) stamp: String,
    pub(super) goes: Goes,
    pub(super) is_withheld: bool,
    /// Where the text on disk goes that the last commit's replaces. `None` where the file itself
    /// goes to the Trash.
    pub(super) replaced: Option<Replaced>,
    /// Whether something stands under its name.
    pub(super) is_on_disk: bool,
    /// Whether Git's index has its name.
    pub(super) is_in_index: bool,
    /// What its changed places are counted against, where they can be.
    compared: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Replaced {
    Held,
    /// There is no room to hold it.
    Trashed,
    /// Nothing can keep it.
    Lost,
}

impl Case {
    pub(super) fn read(repo_root: &Path, asked: &Asked, has_trash: bool) -> Result<Self, String> {
        let operation = hardened_repository(repo_root)
            .operation_in_progress()
            .map_err(|error| coded("git-command-failed", error))?;
        // A bisect only checks out commits, and the row offers Discard during one.
        if !matches!(operation, None | Some(OperationInProgress::Bisect)) {
            return Ok(Self::Refused(Why(Reason::Discard(Refusal::Operation))));
        }
        let listing = Listing::read(repo_root)?;
        let is_asked =
            |file: &&ChangedFile| file.path == asked.path && file.old_path == asked.old_path;
        let Some(file) = listing.files.iter().find(is_asked).cloned() else {
            return Ok(Self::Changed);
        };
        let most = u64::try_from(MOST_HELD).unwrap_or(u64::MAX);
        let seen = look_at(repo_root, &file, most);
        if seen.stamp != asked.stamp {
            return Ok(Self::Changed);
        }
        let index = index_entry(repo_root, &file.path)?;
        let is_on_disk = matches!(seen.on_disk, OnDisk::File(_) | OnDisk::Link(_));
        let goes = goes(&file);
        let staged = StagedText {
            index: index.as_deref(),
            is_on_disk,
        };
        let judged = match refusal(repo_root, &listing, &file, goes, &staged)? {
            Ok(judged) => judged,
            Err(why) => return Ok(Self::Refused(why)),
        };
        if goes == Goes::Trash && !is_on_disk {
            return Ok(Self::Changed);
        }

        let guard = GuardedChange::uncommitted(repo_root, repo_root, ".")?;
        let is_guarded = |name: &String| is_secret_name(name) || guard.would_print(name);
        let is_withheld = file.old_path.iter().any(is_guarded) || is_guarded(&file.path);
        let size = match &seen.on_disk {
            OnDisk::Nothing => Some(0),
            OnDisk::Link(target) => Some(target.len()),
            _ => seen.bytes.as_ref().map(Vec::len),
        };
        let replaced = (goes == Goes::LastCommit).then(|| {
            if size.is_some_and(has_room) {
                Replaced::Held
            } else if has_trash && !is_withheld {
                Replaced::Trashed
            } else {
                Replaced::Lost
            }
        });
        let is_countable = !is_withheld
            && goes != Goes::Trash
            && size.is_some()
            && !judged.is_large_file(&file)
            && !judged.is_never_compared(&file)
            && judged.difference(&file) != Some(Difference::Binary);
        let compared = listing.head.as_ref().filter(|_| is_countable).map(|head| {
            if is_on_disk {
                format!("{head}:{}", file.committed_path())
            } else {
                head.clone()
            }
        });
        Ok(Self::Open(Box::new(Open {
            head: listing.head,
            stamp: seen.stamp,
            goes,
            is_withheld,
            replaced,
            is_on_disk,
            is_in_index: index.is_some(),
            compared,
            file,
        })))
    }
}

fn goes(file: &ChangedFile) -> Goes {
    if file.old_mode == Mode::Nothing {
        Goes::Trash
    } else if file.old_path.is_some() {
        Goes::Both
    } else {
        Goes::LastCommit
    }
}

struct StagedText<'a> {
    /// The id of what Git's index has under the name.
    index: Option<&'a str>,
    is_on_disk: bool,
}

/// Why the file is not discarded, or what was judged of it.
fn refusal(
    repo_root: &Path,
    listing: &Listing,
    file: &ChangedFile,
    goes: Goes,
    staged: &StagedText<'_>,
) -> Result<Result<Judged, Why>, String> {
    let no_tick = |why| Ok(Err(Why(Reason::NoTick(why))));
    if file.how == How::Conflict {
        return no_tick(NoTick::Conflict);
    }
    if file.is_repository() {
        return no_tick(NoTick::OwnRepository);
    }
    if file.is_unseen() {
        return no_tick(NoTick::LineEnds);
    }
    let judged = judge(repo_root, listing, std::slice::from_ref(file), None)?;
    // The other reasons are about a commit of the file alone.
    if let Some(why @ (NoTick::OwnRepository | NoTick::Filter | NoTick::LetterCase)) =
        judged.no_tick(file)
    {
        return no_tick(why);
    }
    if goes != Goes::LastCommit && is_held_under_another_name(repo_root, listing, &file.path)? {
        return no_tick(NoTick::LetterCase);
    }
    let committed = file.committed_path();
    if goes != Goes::Trash {
        // The filter that writes a file can be another than the one that stores it.
        let written = [committed.to_string()];
        if !filtered_files(repo_root, &[], Filtered::Written(&written))?.is_empty() {
            return no_tick(NoTick::Filter);
        }
    }
    let because = |why| Ok(Err(Why(Reason::Discard(why))));
    // A rename that was staged and then edited has the last commit's text staged, and none goes.
    if file.staged == Staged::Partly && staged.index != Some(file.old_id.as_str()) {
        return because(Refusal::StagedApart);
    }
    let is_way_clear = match goes {
        Goes::Trash => true,
        Goes::LastCommit => staged.is_on_disk || is_free(repo_root, committed),
        Goes::Both => is_free(repo_root, committed),
    };
    // Git reads a name as all that is below it, too, and would change those files with this one.
    let is_named = goes != Goes::Trash || staged.index.is_some();
    let crosses = |name: &str| {
        let others = listing.files.iter().filter(|other| other.path != file.path);
        let mut names = others.flat_map(|other| other.old_path.iter().chain([&other.path]));
        names.any(|other| is_below(other, name) || is_below(name, other))
    };
    if !is_way_clear || (is_named && (crosses(committed) || crosses(&file.path))) {
        return because(Refusal::NameTaken);
    }
    Ok(Ok(judged))
}

fn is_below(name: &str, folder: &str) -> bool {
    name.strip_prefix(folder)
        .is_some_and(|rest| rest.starts_with('/'))
}

/// Whether the file at `path`, which is to leave its place, is one that Git holds under another
/// name. The list knows that of names that are alike in writing. Here the disk is asked about every
/// name, so that nothing depends on how it compares them.
pub(super) fn is_held_under_another_name(
    repo_root: &Path,
    listing: &Listing,
    path: &str,
) -> Result<bool, String> {
    let index = printed(repo_root, &["ls-files", "-z"], b"")?;
    let index = index
        .split(|byte| *byte == 0)
        .filter(|name| !name.is_empty());
    let deleted = listing.files.iter().filter(|it| it.how == How::Deleted);
    let names = index.chain(deleted.map(|it| it.path.as_bytes()));
    Ok(HeldFiles::of(repo_root).has_another_name(path.as_bytes(), names))
}

/// The id of what Git's index has under exactly this name.
fn index_entry(repo_root: &Path, path: &str) -> Result<Option<String>, String> {
    let list = [&AS_SPELLED[..], &["ls-files", "-s", "-z", "--", path]].concat();
    let entries = printed(repo_root, &list, b"")?;
    let entries = String::from_utf8_lossy(&entries);
    let mut entries = entries.split('\0').filter_map(|entry| {
        let (facts, name) = entry.split_once('\t')?;
        (name == path).then(|| facts.split(' ').nth(1).map(str::to_string))?
    });
    Ok(entries.next())
}

impl Open {
    pub(super) fn is_held(&self) -> bool {
        self.replaced == Some(Replaced::Held)
    }

    pub(super) fn instead(&self) -> Option<Instead> {
        (self.replaced == Some(Replaced::Trashed)).then_some(Instead::Trash)
    }

    /// The changed places, as Git counts them with no line around them; `None` where there are none
    /// to count, as in a binary, a mode and a rename alone.
    pub(super) fn changes(&self, repo_root: &Path) -> Option<usize> {
        let old = self.compared.as_deref()?;
        let args = ["diff", "--no-color", "-U0", "--inter-hunk-context=0"];
        let asked = [&AS_SPELLED[..], &args, &[old, "--", &self.file.path]].concat();
        // A patch too long to read is a change nobody counts.
        let patch = printed(repo_root, &asked, b"").ok()?;
        let lines = patch.split(|byte| *byte == b'\n');
        let places = lines.filter(|line| line.starts_with(b"@@ ")).count();
        (places > 0).then_some(places)
    }
}
