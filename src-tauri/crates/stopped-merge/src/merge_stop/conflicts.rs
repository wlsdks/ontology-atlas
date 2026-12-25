//! Each file in conflict as the person sees it: what is left to do with it, or how it was settled.

use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use std::sync::LazyLock;

use confined_files::sha256_hex;
use hardened_git::{CommitId, OperationInProgress};
use serde::Serialize;

use super::entries::{Entry, Sides};
use super::marks::{Lengths, Marks};
use super::other_side::applied_commit;
use super::stopped::{Conflict, InIndex, Stopped};
use crate::runner::hardened_repository;
use atlas_contract::coded_error::coded;
use git_review::held_text::Left;
use git_review::repository_changes::{Kind, binary_kind};
use git_review::repository_files::{Listing, look_at, printed};
use shown_changes::held_files::{HeldFiles, readable};
use shown_changes::named_commit::NamedCommit;
use shown_changes::scoped_reads::joined;
use shown_changes::withheld::{FileOnDisk, GuardedChange, is_secret_name, read_without_links};

/// The largest side that is shown as a picture, and the most of a file that is searched for marks.
pub(super) const LARGEST_PICTURE: u64 = 8 * 1024 * 1024;
/// No pointer of Git LFS is longer.
const LONGEST_POINTER: u64 = 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Shape {
    /// Git wrote both sides into the file, between marks.
    Marks,
    /// Git wrote no marks: our side stands on disk alone.
    PickSide,
    DeletedHere,
    DeletedThere,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Settled {
    Edited,
    Ours,
    Theirs,
    Kept,
    Deleted,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Sizes {
    pub(super) ours: Option<u64>,
    pub(super) theirs: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct GitConflict {
    pub(super) path: String,
    /// Of the file as its row in the list of changed files has it, sent back with a choice.
    pub(super) stamp: String,
    /// Conflicts that still have their marks; none is counted of a withheld file.
    places: usize,
    pub(super) shape: Shape,
    /// `None` while it is open.
    pub(super) settled: Option<Settled>,
    /// In bytes; none of a withheld file, or of a side that has no such file.
    sides: Sizes,
    /// `git_conflict_image` answers both sides.
    pub(super) image: bool,
    #[serde(skip)]
    pub(super) is_withheld: bool,
    #[serde(skip)]
    pub(super) marks: Marks,
}

/// Every conflict of `stopped`, in order of name.
pub(super) fn conflicts(repo_root: &Path, stopped: &Stopped) -> Result<Vec<GitConflict>, String> {
    if stopped.conflicts.is_empty() {
        return Ok(Vec::new());
    }
    let names: Vec<&str> = stopped.conflicts.keys().map(String::as_str).collect();
    let (guard, applied, listing, lengths, blobs) = std::thread::scope(|scope| {
        let guard = scope.spawn(|| GuardedChange::uncommitted(repo_root, repo_root, "."));
        let applied = scope.spawn(|| Applied::read(repo_root, stopped));
        let (marked, unseen) = &stopped.marked;
        let listing = scope.spawn(move || Listing::read_beside(repo_root, marked, unseen));
        let lengths = scope.spawn(|| Lengths::read(repo_root, &stopped.sides(repo_root)?, &names));
        let blobs = Blobs::read(repo_root, stopped.conflicts.values());
        (
            joined(guard),
            joined(applied),
            joined(listing),
            joined(lengths),
            blobs,
        )
    });
    let lengths = lengths??;
    let mut blobs = blobs?;
    if lengths.are_many() {
        blobs.read_sides(repo_root, stopped.conflicts.values())?;
    }
    let look = Look {
        repo_root,
        stopped,
        held: HeldFiles::of(repo_root),
        guard: guard??,
        applied: applied??,
        listing: listing??,
        lengths,
        blobs,
    };
    let each = stopped.conflicts.iter();
    Ok(each.map(|(path, it)| look.at(path, it)).collect())
}

/// Whether nobody is shown the text of the file. Where a folder took its name, its own stands before
/// the `~`.
pub(super) fn is_withheld(guard: &GuardedChange, path: &str) -> bool {
    let own = path.rsplit_once('~').map(|(own, _)| own);
    let mut names = std::iter::once(path).chain(own);
    names.any(|name| is_secret_name(name) || guard.withheld().contains(name))
}

/// What the commit being applied brings, which no name in the index or on disk may say: a file that it
/// renamed from a secret one.
enum Applied {
    /// Of a merge, whose commits the uncommitted change knows.
    Known,
    Change(Box<GuardedChange>),
    /// A mailed patch, of whose commit nothing is here. Beside a secret file any other could hold its
    /// text.
    Untold {
        has_secret: bool,
    },
}

impl Applied {
    fn read(repo_root: &Path, stopped: &Stopped) -> Result<Self, String> {
        if stopped.operation == OperationInProgress::Merge {
            return Ok(Self::Known);
        }
        if let Some(id) = applied_commit(repo_root, stopped.operation)? {
            let parents = printed(repo_root, &["log", "-1", "--format=%P", &id, "--"], b"")?;
            let commit = NamedCommit::new(&id, &readable(&parents));
            let change = GuardedChange::of_commit(repo_root, ".", &commit)?;
            return Ok(Self::Change(Box::new(change)));
        }
        let change = GuardedChange::uncommitted(repo_root, repo_root, ".")?;
        let mut conflicts = stopped.conflicts.keys();
        let has_secret =
            !change.withheld().is_empty() || conflicts.any(|name| is_secret_name(name));
        Ok(Self::Untold { has_secret })
    }

    fn withholds(&self, path: &str) -> bool {
        match self {
            Self::Known => false,
            Self::Change(change) => is_withheld(change, path),
            Self::Untold { has_secret } => *has_secret,
        }
    }
}

struct Look<'a> {
    repo_root: &'a Path,
    stopped: &'a Stopped,
    held: HeldFiles<'a>,
    guard: GuardedChange,
    applied: Applied,
    listing: Listing,
    lengths: Lengths,
    blobs: Blobs,
}

impl Look<'_> {
    fn at(&self, path: &str, conflict: &Conflict) -> GitConflict {
        let on_disk =
            read_without_links(self.repo_root, &self.repo_root.join(path), LARGEST_PICTURE);
        let text = match &on_disk {
            FileOnDisk::Read(text) => Some(text.as_slice()),
            _ => None,
        };
        let candidates = self.lengths.of(path);
        let marks = self.marks(conflict, &candidates, text.unwrap_or_default());
        let shape = self.shape(conflict, &candidates);
        let is_withheld = is_withheld(&self.guard, path) || self.applied.withholds(path);
        let sizes = if is_withheld {
            Sizes::default()
        } else {
            self.blobs.sizes(&conflict.sides)
        };
        let is_small = |size: Option<u64>| size.is_none_or(|size| size <= LARGEST_PICTURE);
        let image = !is_withheld
            && shape != Shape::Marks
            && binary_kind(path) == Kind::Image
            && self.blobs.are_plain(&conflict.sides)
            && is_small(sizes.ours)
            && is_small(sizes.theirs);
        GitConflict {
            path: path.to_string(),
            stamp: self.stamp(path, conflict),
            places: text
                .filter(|_| !is_withheld && shape == Shape::Marks)
                .map_or(0, |text| marks.places_in(text)),
            shape,
            settled: self.settled(path, conflict, shape, marks, text),
            sides: sizes,
            image,
            is_withheld,
            marks,
        }
    }

    /// Which of `candidates` are the marks of the file: those that `text`, what is on disk, has in a
    /// line of its own. Where it has none left, those Git writes now.
    fn marks(&self, conflict: &Conflict, candidates: &[Marks], text: &[u8]) -> Marks {
        if let [marks] = candidates {
            return *marks;
        }
        let Conflict { sides, left, .. } = conflict;
        let of = |entry: &Option<Entry>| {
            let text = entry.as_ref().and_then(|entry| self.blobs.text(&entry.id));
            text.unwrap_or_default()
        };
        let sides = [of(&sides.ours), of(&sides.theirs)];
        let is_own = |marks: &&Marks| {
            let known: BTreeSet<&[u8]> =
                sides.iter().flat_map(|side| marks.ends_in(side)).collect();
            !marks.ends_in(text).is_subset(&known)
        };
        let is_written = |marks: &&Marks| marks.are_in(of(left));
        let mut each = candidates.iter();
        let own = each.clone().find(is_own);
        let own = own.or_else(|| each.clone().find(is_written));
        own.or_else(|| each.next()).copied().unwrap_or_default()
    }

    fn shape(&self, conflict: &Conflict, candidates: &[Marks]) -> Shape {
        let Sides { ours, theirs, .. } = &conflict.sides;
        let (Some(ours), Some(theirs)) = (ours, theirs) else {
            return if ours.is_some() {
                Shape::DeletedThere
            } else {
                Shape::DeletedHere
            };
        };
        let are_files = ours.is_file() && theirs.is_file();
        if !are_files || !self.blobs.are_plain(&conflict.sides) {
            return Shape::PickSide;
        }
        let has_marks = match &conflict.left {
            // It is a side as it was, whatever that side's own text looks like.
            Some(left) if [&ours.id, &theirs.id].contains(&&left.id) => false,
            Some(left) => self
                .blobs
                .text(&left.id)
                .is_some_and(|text| candidates.iter().any(|marks| marks.are_in(text))),
            // Git writes marks into a text.
            None => [ours, theirs].iter().all(|side| {
                let text = self.blobs.text(&side.id);
                text.is_some_and(|text| !text.contains(&0))
            }),
        };
        if has_marks {
            Shape::Marks
        } else {
            Shape::PickSide
        }
    }

    /// How the person settled it, here, in an editor or in a terminal. That no mark is found settles
    /// only a file that had some.
    fn settled(
        &self,
        path: &str,
        conflict: &Conflict,
        shape: Shape,
        marks: Marks,
        text: Option<&[u8]>,
    ) -> Option<Settled> {
        let sides = &conflict.sides;
        let is_gone = || !self.stopped.stands(&self.held, path);
        let staged = match &conflict.in_index {
            InIndex::Settled(None) => return is_gone().then_some(Settled::Deleted),
            // Both sides took the file away, and there is nothing to choose.
            InIndex::Open if sides.ours.is_none() && sides.theirs.is_none() => {
                return is_gone().then_some(Settled::Deleted);
            }
            InIndex::Open => None,
            InIndex::Settled(Some(entry)) => (!self.stopped.edited.contains(path)).then_some(entry),
        };
        let is_side = |side: &Option<Entry>| staged.is_some() && staged == side.as_ref();
        match shape {
            Shape::DeletedHere | Shape::DeletedThere => staged.map(|_| Settled::Kept),
            _ if is_side(&sides.ours) => Some(Settled::Ours),
            _ if is_side(&sides.theirs) => Some(Settled::Theirs),
            Shape::PickSide => staged.map(|_| Settled::Edited),
            Shape::Marks => text
                .is_some_and(|text| !marks.are_in(text))
                .then_some(Settled::Edited),
        }
    }

    fn stamp(&self, path: &str, conflict: &Conflict) -> String {
        static KEY: LazyLock<String> =
            LazyLock::new(|| format!("{}{}", uuid::Uuid::new_v4(), uuid::Uuid::new_v4()));
        let listed = self.listing.files.iter().find(|file| file.path == path);
        if let Some(file) = listed {
            return look_at(self.repo_root, file, 0).stamp;
        }
        // The file is as the last commit has it, so no list of changed files holds it.
        let left = match Left::read(self.repo_root, path) {
            Left::Unknown => uuid::Uuid::new_v4().to_string(),
            left => format!("{left:?}"),
        };
        let whole = format!("{} {path} {left} {:?}", *KEY, conflict.in_index);
        let mut stamp = sha256_hex(whole.as_bytes());
        stamp.truncate(32);
        stamp
    }
}

/// What the objects of the conflicts say that their entries do not.
pub(super) struct Blobs {
    sizes: HashMap<String, u64>,
    texts: HashMap<String, Vec<u8>>,
}

impl Blobs {
    fn read<'a>(
        repo_root: &Path,
        conflicts: impl Iterator<Item = &'a Conflict>,
    ) -> Result<Self, String> {
        let mut sides = BTreeSet::new();
        let mut compared = BTreeSet::new();
        for Conflict {
            sides: of, left, ..
        } in conflicts
        {
            let of_both = [&of.ours, &of.theirs].into_iter().flatten();
            let ids: Vec<&str> = of_both
                .filter(|side| !side.is_repository())
                .map(|side| side.id.as_str())
                .collect();
            sides.extend(ids.iter().copied());
            match left.as_ref().map(|left| left.id.as_str()) {
                Some(left) if ids.contains(&left) => {}
                Some(left) => compared.extend([left]),
                None => compared.extend(ids),
            }
        }
        let every = sides.union(&compared).map(|id| format!("{id}\n"));
        Self::of(repo_root, every.collect(), |id| {
            if compared.contains(id) {
                LARGEST_PICTURE
            } else {
                LONGEST_POINTER
            }
        })
    }

    /// Reads the text of both sides of each conflict too.
    fn read_sides<'a>(
        &mut self,
        repo_root: &Path,
        conflicts: impl Iterator<Item = &'a Conflict>,
    ) -> Result<(), String> {
        let sides = conflicts.flat_map(|it| [&it.sides.ours, &it.sides.theirs]);
        let ids = sides.flatten().filter(|side| !side.is_repository());
        let missing = ids.filter(|side| self.text(&side.id).is_none());
        let asked: BTreeSet<String> = missing.map(|side| format!("{}\n", side.id)).collect();
        if !asked.is_empty() {
            let read = Self::of(repo_root, asked.into_iter().collect(), |_| LARGEST_PICTURE)?;
            self.texts.extend(read.texts);
        }
        Ok(())
    }

    /// The blobs `asked` for, one id in a line, each with its text where that has no more bytes than
    /// `most` says.
    pub(super) fn of(
        repo_root: &Path,
        asked: String,
        most: impl Fn(&str) -> u64,
    ) -> Result<Self, String> {
        let check = ["cat-file", "--batch-check"];
        let answer = printed(repo_root, &check, asked.as_bytes())?;
        let mut measured = HashMap::new();
        for line in String::from_utf8_lossy(&answer).lines() {
            // `<id> blob <size>`; a file of a partial clone may be missing.
            if let [id, "blob", size] = line.split(' ').collect::<Vec<_>>()[..] {
                measured.insert(id.to_string(), size.parse().unwrap_or(u64::MAX));
            }
        }
        let is_read = |(id, size): &(&String, &u64)| **size <= most(id);
        let read: Vec<CommitId> = measured
            .iter()
            .filter(is_read)
            .filter_map(|(id, _)| CommitId::new(id))
            .collect();
        let mut texts = HashMap::new();
        for some in read.chunks(4) {
            let read = hardened_repository(repo_root).blobs_by_id(some);
            let read = read.map_err(|error| coded("git-command-failed", error))?;
            let ids = some.iter().map(|id| id.as_str().to_string());
            texts.extend(ids.zip(read).filter_map(|(id, text)| Some((id, text?))));
        }
        Ok(Self {
            sizes: measured,
            texts,
        })
    }

    pub(super) fn text(&self, id: &str) -> Option<&[u8]> {
        self.texts.get(id).map(Vec::as_slice)
    }

    fn sizes(&self, sides: &Sides) -> Sizes {
        let size = |side: &Option<Entry>| {
            let id = &side.as_ref()?.id;
            self.pointed_at(id).or_else(|| self.sizes.get(id).copied())
        };
        Sizes {
            ours: size(&sides.ours),
            theirs: size(&sides.theirs),
        }
    }

    /// Whether Git itself holds the content of each side.
    fn are_plain(&self, sides: &Sides) -> bool {
        let mut sides = sides.ours.iter().chain(&sides.theirs);
        sides.all(|side| side.is_file() && self.pointed_at(&side.id).is_none())
    }

    /// The size of the file that Git LFS holds for the blob `id`, known by the form of its pointer.
    fn pointed_at(&self, id: &str) -> Option<u64> {
        if *self.sizes.get(id)? > LONGEST_POINTER {
            return None;
        }
        let text = std::str::from_utf8(self.text(id)?).ok()?;
        let has_hash = text.lines().any(|line| line.starts_with("oid sha256:"));
        let is_pointer = text.starts_with("version https://") && has_hash;
        let mut lines = text.lines().filter(|_| is_pointer);
        lines.find_map(|line| line.strip_prefix("size ")?.parse().ok())
    }
}
