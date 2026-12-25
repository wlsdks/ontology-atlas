//! One row for each changed file: what happened to it, what is shown of it, and what a commit that
//! nobody has touched yet would take.

use std::collections::HashMap;
use std::path::Path;

use hardened_git::{BlobAt, CommitId, OperationInProgress, RepoPath};
use serde::Serialize;

use super::MAX_ROWS;
use super::order::{Documents, sort};
use crate::repository_files::{
    ChangedFile, Difference, How, Judged, LARGEST_READ, Listing, Mode, NoTick, OnDisk, Seen,
    Staged, judge, look_at, side_by_side,
};
use crate::runner::hardened_repository;
use atlas_contract::coded_error::coded;
use shown_changes::held_files::readable;
use shown_changes::passages::declared_names;
use shown_changes::passages::versions::MAX_DOCUMENT_BYTES;
use shown_changes::scoped_reads::joined;
use shown_changes::withheld::{GuardedChange, is_secret_name};

/// A file with more changed lines than this starts folded.
pub(super) const FOLDED_OVER: usize = 1_000;
/// A file that Git itself draws as a picture elsewhere, by the end of its name.
const PICTURES: [&str; 11] = [
    "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "icns", "tif", "tiff",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct GitChangedRow {
    path: String,
    old_path: Option<String>,
    /// Sent back with a commit, a Discard or a side chosen, which refuse any other content.
    stamp: String,
    change: Change,
    kind: Kind,
    /// For a document of the open folder, what its front matter says.
    document: Option<Named>,
    added: Option<usize>,
    removed: Option<usize>,
    /// On disk, or in the last commit for a deleted file. `None` with a secret name.
    bytes: Option<u64>,
    /// Where a link leads. It is not followed.
    target: Option<String>,
    submodule: Option<Submodule>,
    staged: StagedPart,
    starts_ticked: bool,
    left_out: Option<LeftOut>,
    no_tick: Option<NoTick>,
    can_discard: bool,
    folded: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Change {
    Added,
    Modified,
    Deleted,
    Renamed,
    Conflict,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Kind {
    Text,
    Binary,
    Image,
    Lfs,
    Submodule,
    Link,
    Permissions,
}

#[derive(Debug, Default, Serialize)]
struct Named {
    title: Option<String>,
    kind: Option<String>,
}

/// Short commits: before, and as the folder stands.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Submodule {
    from: Option<String>,
    to: Option<String>,
    changed_inside: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum StagedPart {
    None,
    Whole,
    Partly,
}

/// What the row says while it is unticked. The first three also keep it from starting ticked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum LeftOut {
    Secret,
    PartlyStaged,
    TooLarge,
    Staged,
}

/// The rows of `listing` as they are drawn, [`MAX_ROWS`] at most; its files are left in that order.
pub(super) fn read(
    repo_root: &Path,
    vault_dir: &Path,
    listing: &mut Listing,
    operation: Option<OperationInProgress>,
) -> Result<Vec<GitChangedRow>, String> {
    let documents = Documents::of(repo_root, vault_dir);
    let are_documents = sort(&mut listing.files, &documents);
    let is_later_staged = listing
        .files
        .iter()
        .skip(MAX_ROWS)
        .any(|file| file.staged != Staged::Nothing);
    let drawn = listing.files.iter().zip(&are_documents).take(MAX_ROWS);
    let drawn: Vec<(&ChangedFile, bool)> = drawn.map(|(file, is)| (file, *is)).collect();
    let files: Vec<ChangedFile> = drawn.iter().map(|(file, _)| (*file).clone()).collect();

    let (guard, seen, judged) = std::thread::scope(|scope| {
        let guard = scope.spawn(|| GuardedChange::uncommitted(repo_root, repo_root, "."));
        let seen = scope.spawn(|| {
            side_by_side(&drawn, |(file, is_document)| {
                let keep = if *is_document { MAX_DOCUMENT_BYTES } else { 0 };
                look_at(repo_root, file, keep)
            })
        });
        let judged = judge(repo_root, listing, &files, operation);
        (joined(guard), joined(seen), judged)
    });
    let (guard, seen, judged) = (guard??, seen??, judged?);
    let gone = Gone::read(repo_root, listing.head.as_deref(), &drawn, &guard)?;

    let is_any_staged = is_later_staged
        || files
            .iter()
            .any(|file| file.staged != Staged::Nothing && judged.no_tick(file).is_none());
    let row = |((file, is_document), seen): (&(&ChangedFile, bool), Seen)| {
        let facts = Facts {
            is_withheld: is_withheld(&guard, file),
            seen,
            judged: &judged,
            gone: &gone,
        };
        let is_free = matches!(operation, None | Some(OperationInProgress::Bisect));
        facts.row(file, *is_document, is_any_staged, is_free)
    };
    Ok(drawn.iter().zip(seen).map(row).collect())
}

/// Whether a name of the file is secret, or this same change gave it a secret file's text.
pub(super) fn is_withheld(guard: &GuardedChange, file: &ChangedFile) -> bool {
    let mut names = file.old_path.iter().chain([&file.path]);
    names.any(|name| is_secret_name(name) || guard.withheld().contains(name))
}

/// What the last commit has of the files that are gone.
#[derive(Default)]
struct Gone {
    sizes: HashMap<String, u64>,
    /// The text of a document, and the target of a link.
    texts: HashMap<String, Vec<u8>>,
}

impl Gone {
    fn read(
        repo_root: &Path,
        head: Option<&str>,
        files: &[(&ChangedFile, bool)],
        guard: &GuardedChange,
    ) -> Result<Self, String> {
        let Some(head) = head.and_then(CommitId::new) else {
            return Ok(Self::default());
        };
        let mut asked = Vec::new();
        for (file, is_document) in files {
            let is_asked = file.disk_mode == Mode::Nothing
                && file.old_mode != Mode::Nothing
                && file.old_mode != Mode::Repository
                && !is_withheld(guard, file);
            let path = RepoPath::from_parts(file.path.split('/')).filter(|_| is_asked);
            if let Some(path) = path {
                let commit = head.clone();
                let is_read = *is_document || file.old_mode == Mode::Link;
                asked.push((file.path.clone(), is_read, BlobAt { commit, path }));
            }
        }
        if asked.is_empty() {
            return Ok(Self::default());
        }
        let failed = |error| coded("git-command-failed", error);
        let repository = hardened_repository(repo_root);
        let blobs: Vec<BlobAt> = asked.iter().map(|(_, _, blob)| blob.clone()).collect();
        let sizes = repository.blob_sizes(&blobs).map_err(failed)?;
        let mut gone = Self::default();
        let mut read = Vec::new();
        for ((name, is_read, blob), size) in asked.into_iter().zip(sizes) {
            let Some(size) = size else { continue };
            gone.sizes.insert(name.clone(), size);
            if is_read && size <= MAX_DOCUMENT_BYTES {
                read.push((name, blob));
            }
        }
        // A batch holds 64 MiB at most, and a document 2.
        for read in read.chunks(16) {
            let blobs: Vec<BlobAt> = read.iter().map(|(_, blob)| blob.clone()).collect();
            let texts = repository.blobs(&blobs).map_err(failed)?;
            let names = read.iter().map(|(name, _)| name.clone());
            let found = names.zip(texts);
            gone.texts
                .extend(found.filter_map(|(name, text)| Some((name, text?))));
        }
        Ok(gone)
    }
}

struct Facts<'a> {
    is_withheld: bool,
    seen: Seen,
    judged: &'a Judged,
    gone: &'a Gone,
}

impl Facts<'_> {
    fn row(
        self,
        file: &ChangedFile,
        is_document: bool,
        is_any_staged: bool,
        is_free: bool,
    ) -> GitChangedRow {
        let kind = self.kind(file);
        let no_tick = self.judged.no_tick(file);
        let bytes = self.bytes(file, kind);
        let left_out = self.left_out(file, kind, bytes, no_tick);
        let is_kept_out = matches!(
            left_out,
            Some(LeftOut::Secret | LeftOut::PartlyStaged | LeftOut::TooLarge)
        );
        let (added, removed) = self.counts(file, kind).unzip();
        let is_nowhere = file.old_mode == Mode::Nothing && file.disk_mode == Mode::Nothing;
        GitChangedRow {
            path: file.path.clone(),
            old_path: file.old_path.clone(),
            change: match file.how {
                How::Added => Change::Added,
                How::Modified => Change::Modified,
                How::Deleted => Change::Deleted,
                How::Renamed => Change::Renamed,
                How::Conflict => Change::Conflict,
            },
            kind,
            document: is_document.then(|| self.names(file)),
            added,
            removed,
            bytes,
            target: self.target(file, kind),
            submodule: (kind == Kind::Submodule).then(|| self.submodule(file)),
            staged: match file.staged {
                Staged::Nothing => StagedPart::None,
                Staged::Whole => StagedPart::Whole,
                Staged::Partly => StagedPart::Partly,
            },
            starts_ticked: no_tick.is_none()
                && !is_kept_out
                && (!is_any_staged || file.staged == Staged::Whole),
            left_out,
            no_tick,
            // An act that Git was stopped in owns the files it changed until it ends.
            can_discard: is_free
                && !is_nowhere
                && file.how != How::Conflict
                && kind != Kind::Submodule
                && !file.is_unseen()
                && !matches!(
                    no_tick,
                    Some(NoTick::OwnRepository | NoTick::Filter | NoTick::LetterCase)
                ),
            folded: added.unwrap_or_default() + removed.unwrap_or_default() > FOLDED_OVER,
            stamp: self.seen.stamp,
        }
    }

    fn kind(&self, file: &ChangedFile) -> Kind {
        let mode = if file.disk_mode == Mode::Nothing {
            file.old_mode
        } else {
            file.disk_mode
        };
        if mode == Mode::Repository {
            return Kind::Submodule;
        }
        if mode == Mode::Link || matches!(self.seen.on_disk, OnDisk::Link(_)) {
            return Kind::Link;
        }
        // Whether a withheld file holds text is a fact of its content.
        if self.is_withheld {
            return Kind::Text;
        }
        if self.judged.is_large_file(file) {
            return Kind::Lfs;
        }
        let difference = self.judged.difference(file);
        let is_same_text = matches!(
            difference,
            Some(Difference::Lines {
                added: 0,
                removed: 0
            })
        );
        let is_mode_changed = file.old_mode.is_text_or_binary() && file.old_mode != mode;
        if is_same_text && is_mode_changed && file.how == How::Modified {
            return Kind::Permissions;
        }
        let is_binary = match (difference, &self.seen.on_disk) {
            (Some(difference), _) => difference == Difference::Binary,
            (None, OnDisk::File(facts)) => facts.is_binary || self.judged.is_never_compared(file),
            _ => false,
        };
        if is_binary {
            binary_kind(&file.path)
        } else {
            Kind::Text
        }
    }

    fn counts(&self, file: &ChangedFile, kind: Kind) -> Option<(usize, usize)> {
        if self.is_withheld || !matches!(kind, Kind::Text | Kind::Permissions) {
            return None;
        }
        match (self.judged.difference(file), &self.seen.on_disk) {
            (Some(Difference::Lines { added, removed }), _) => Some((added, removed)),
            (None, OnDisk::File(facts))
                if file.old_mode == Mode::Nothing
                    && self.judged.no_tick(file) != Some(NoTick::Filter) =>
            {
                facts.lines.map(|lines| (lines, 0))
            }
            _ => None,
        }
    }

    fn bytes(&self, file: &ChangedFile, kind: Kind) -> Option<u64> {
        if self.is_withheld || matches!(kind, Kind::Link | Kind::Submodule) {
            return None;
        }
        match &self.seen.on_disk {
            OnDisk::File(facts) => Some(facts.size),
            // What the last commit has of a file kept elsewhere is its pointer.
            OnDisk::Nothing if kind != Kind::Lfs => self.gone.sizes.get(&file.path).copied(),
            _ => None,
        }
    }

    fn left_out(
        &self,
        file: &ChangedFile,
        kind: Kind,
        bytes: Option<u64>,
        no_tick: Option<NoTick>,
    ) -> Option<LeftOut> {
        let is_large = kind != Kind::Lfs && bytes.is_some_and(|bytes| bytes > LARGEST_READ);
        if self.is_withheld {
            Some(LeftOut::Secret)
        } else if no_tick.is_some() {
            None
        } else if file.staged == Staged::Partly {
            Some(LeftOut::PartlyStaged)
        } else if is_large && file.disk_mode != Mode::Nothing {
            Some(LeftOut::TooLarge)
        } else {
            (file.staged == Staged::Whole).then_some(LeftOut::Staged)
        }
    }

    fn names(&self, file: &ChangedFile) -> Named {
        let text = self.seen.bytes.as_ref();
        let text = text.or_else(|| self.gone.texts.get(&file.path));
        let Some(text) = text.filter(|_| !self.is_withheld) else {
            return Named::default();
        };
        let (kind, _, title) = declared_names(&String::from_utf8_lossy(text));
        Named { title, kind }
    }

    fn target(&self, file: &ChangedFile, kind: Kind) -> Option<String> {
        if kind != Kind::Link || self.is_withheld {
            return None;
        }
        match &self.seen.on_disk {
            OnDisk::Link(target) => Some(readable(target)),
            _ => self.gone.texts.get(&file.path).map(|text| readable(text)),
        }
    }

    fn submodule(&self, file: &ChangedFile) -> Submodule {
        let is_committed = file.old_mode == Mode::Repository;
        Submodule {
            from: is_committed.then(|| short(&file.old_id)),
            to: match &self.seen.on_disk {
                OnDisk::Repository(Some(commit)) => Some(short(commit)),
                _ => None,
            },
            changed_inside: file.inside.is_some_and(|inside| inside.is_changed),
        }
    }
}

/// Whether the name is that of a picture.
pub fn is_picture(path: &str) -> bool {
    binary_kind(path) == Kind::Image
}

/// A picture among the binary files, which the page may show by its size.
pub(crate) fn binary_kind(path: &str) -> Kind {
    let end = path
        .rsplit_once('.')
        .map(|(_, end)| end.to_ascii_lowercase());
    if end.is_some_and(|end| PICTURES.contains(&end.as_str())) {
        Kind::Image
    } else {
        Kind::Binary
    }
}

fn short(commit: &str) -> String {
    commit.chars().take(7).collect()
}
