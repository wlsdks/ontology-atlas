//! The one walk of a vault: which folders it enters, which files it lists, how deep it goes and
//! how many files it lists before it stops. The app's map, the program an agent talks to, undo's
//! copy of the vault and the search index all list a vault through [`walk_vault`] or judge one path
//! with [`vault_walk_lists`], so a note one of them lists is a note every one of them lists.
//! The WebView's walk (`walk-vault.ts`) keeps the same constants, which
//! `vault-walk-rules.contract.test.ts` compares with these.

use std::fs::{self, DirEntry};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;

use crate::literal_path::{plain_path, verbatim_path};
use crate::memory_folder::{HeldKind, MemoryFolder, held_at};
use crate::slug_rules::{VAULT_SOURCES_DIR, is_vault_source_path};
use crate::stable_read::FileStamp;

/// How many folders below the root a walk enters: a file at `a/b/.../l/note.md` with twelve
/// folders above it is listed, one a folder deeper is not. Deeper usually means someone else's
/// tree, such as a dependency or a build copied into the vault.
pub const VAULT_WALK_MAX_DEPTH: usize = 12;
/// How many files a walk lists before it stops; far above any document folder.
pub const VAULT_WALK_MAX_ENTRIES: usize = 100_000;
/// Folders a walk never enters, besides every hidden one: what a package manager or a build
/// writes. Notes kept under one of these names are not notes of the vault.
pub const VAULT_SKIPPED_FOLDERS: [&str; 4] = ["node_modules", "out", "build", "dist"];
/// The skipped folders a build writes, as opposed to a package manager. Someone may still have
/// kept notes in one, so a walk looks inside it for a `.md` file and names it when it finds one
/// (`WalkOutcome::skipped_with_notes`): a note is never left out without anyone being told.
pub const VAULT_BUILD_OUTPUT_FOLDERS: [&str; 3] = ["out", "build", "dist"];
/// How many names one walk reads, across every build output folder, looking for a note. A folder
/// still unanswered when they run out is named: the walk cannot say it holds none.
pub const VAULT_SKIPPED_PROBE_MAX_ENTRIES: usize = 2_000;
/// A folder holding a file of this name declares itself a cache (bford.info/cachedir) and is not
/// entered; the walk has to read its names to know.
pub const VAULT_CACHE_DIR_TAG: &str = "CACHEDIR.TAG";
/// Image files a walk lists beside the notes, compared lower-cased.
pub const VAULT_IMAGE_EXTENSIONS: [&str; 8] =
    ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"];
/// The largest note a walk's reader opens. A larger one is reported as an issue rather than read:
/// its words would cost more memory than every other note together, and no person wrote it.
pub const VAULT_NOTE_MAX_BYTES: u64 = 32 * 1024 * 1024;

/// What a listed file is to the vault.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WalkedKind {
    /// A `.md` file outside `sources/`: a note.
    Note,
    /// A picture a note can show.
    Image,
    /// Any file below the root's `sources/` folder, listed by name and never parsed.
    Source,
}

/// Why a walk listed part of the vault. A walk that stopped for both reasons says `Entries`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum WalkPartial {
    /// A folder deeper than [`VAULT_WALK_MAX_DEPTH`] was not entered; the rest was walked.
    Depth,
    /// The walk listed [`VAULT_WALK_MAX_ENTRIES`] files and stopped.
    Entries,
}

/// Whether a name is hidden. A walk lists no hidden file and enters no hidden folder.
pub fn vault_walk_skips_name(name: &str) -> bool {
    name.starts_with('.')
}

/// Whether a walk leaves the folder named `name` unentered, whatever it holds.
pub fn vault_walk_skips_folder(name: &str) -> bool {
    vault_walk_skips_name(name) || VAULT_SKIPPED_FOLDERS.contains(&name)
}

/// What the file at `relative` (`/` separators, below the root) named `name` is to a walk that
/// reaches it, or `None` for a file it does not list.
pub fn walked_kind(relative: &str, name: &str) -> Option<WalkedKind> {
    if is_vault_source_path(relative) {
        return Some(WalkedKind::Source);
    }
    if name.ends_with(".md") {
        return Some(WalkedKind::Note);
    }
    let (_, extension) = name.rsplit_once('.')?;
    VAULT_IMAGE_EXTENSIONS
        .contains(&extension.to_ascii_lowercase().as_str())
        .then_some(WalkedKind::Image)
}

/// What a walk would make of `relative` (below `root`, `/` or `\` separated): the kind it lists the
/// file as, or `None` when it would not list it. A file that does not exist yet is judged as the
/// walk would list it once it is written: every folder on the way that exists is a real folder
/// (never a link) with no cache tag, and one not made yet is made by the write as a plain folder.
/// The entry budget is not judged; a walk that stops at it says so itself.
pub fn vault_walk_lists(root: &Path, relative: &str) -> Option<WalkedKind> {
    let segments: Vec<&str> = relative.split(['/', '\\']).collect();
    let (file, folders) = segments.split_last()?;
    if folders.len() > VAULT_WALK_MAX_DEPTH
        || segments
            .iter()
            .any(|segment| segment.is_empty() || vault_walk_skips_name(segment))
        || folders.iter().any(|folder| vault_walk_skips_folder(folder))
    {
        return None;
    }
    let kind = walked_kind(&segments.join("/"), file)?;
    if let Some((folder, _)) = held_at(root) {
        return folder.and_then(|folder| held_walk_lists(&folder, folders, file, kind));
    }
    let mut dir = root.to_path_buf();
    for folder in std::iter::once(None).chain(folders.iter().map(Some)) {
        if let Some(folder) = folder {
            dir.push(folder);
        }
        match fs::symlink_metadata(&dir) {
            Ok(metadata) if !metadata.is_dir() => return None,
            // The walk prunes a folder holding an entry of that name, whatever kind it is.
            Ok(_) if fs::symlink_metadata(dir.join(VAULT_CACHE_DIR_TAG)).is_ok() => return None,
            Ok(_) => {}
            Err(_) => return Some(kind),
        }
    }
    match fs::symlink_metadata(dir.join(file)) {
        Ok(metadata) if !metadata.is_file() => None,
        _ => Some(kind),
    }
}

/// [`vault_walk_lists`]'s look at the places on the way to a held file, as the disk is asked.
fn held_walk_lists(
    held: &MemoryFolder,
    folders: &[&str],
    file: &str,
    kind: WalkedKind,
) -> Option<WalkedKind> {
    let mut place = String::new();
    for folder in std::iter::once(None).chain(folders.iter().map(Some)) {
        if let Some(folder) = folder {
            if !place.is_empty() {
                place.push('/');
            }
            place.push_str(folder);
        }
        let tag = if place.is_empty() {
            VAULT_CACHE_DIR_TAG.to_string()
        } else {
            format!("{place}/{VAULT_CACHE_DIR_TAG}")
        };
        match held.kind_at(&place) {
            Some(HeldKind::File) => return None,
            Some(HeldKind::Folder) if held.kind_at(&tag).is_some() => return None,
            Some(HeldKind::Folder) => {}
            None => return Some(kind),
        }
    }
    let at = if place.is_empty() {
        file.to_string()
    } else {
        format!("{place}/{file}")
    };
    match held.kind_at(&at) {
        Some(HeldKind::Folder) => None,
        _ => Some(kind),
    }
}

/// Where a listed file came from: the disk's listing entry, or a held file's facts.
pub enum WalkedEntry<'a> {
    /// [`DirEntry::metadata`] costs one `lstat` relative to the open folder on Unix and nothing on
    /// Windows, where the listing carries it.
    Disk(&'a DirEntry),
    Held(FileStamp),
}

/// One file a walk lists.
pub struct WalkedFile<'a> {
    /// Below the root, `/` separated.
    pub relative: &'a str,
    pub kind: WalkedKind,
    /// The absolute path, spelled as the root was given (no `\\?\` added).
    pub path: &'a Path,
    pub entry: WalkedEntry<'a>,
}

impl WalkedFile<'_> {
    /// The file's size and modification time in whole milliseconds (rounded toward zero, as a
    /// time before 1970 is negative), or `None` when it went while the folder was listed.
    pub fn size_and_modified_ms(&self) -> Option<(u64, i64)> {
        match &self.entry {
            WalkedEntry::Disk(entry) => {
                let metadata = entry.metadata().ok()?;
                let modified = metadata.modified().ok()?;
                let ms = match modified.duration_since(std::time::UNIX_EPOCH) {
                    Ok(since) => i64::try_from(since.as_millis()).ok()?,
                    Err(before) => -i64::try_from(before.duration().as_millis()).ok()?,
                };
                Some((metadata.len(), ms))
            }
            WalkedEntry::Held(stamp) => Some((
                stamp.size(),
                // Held times are whole milliseconds, so either rounding gives them back.
                i64::try_from(stamp.modified_whole_milliseconds()).ok()?,
            )),
        }
    }
}

/// What a walk found besides its files.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct WalkOutcome {
    /// `None` when every file the rule admits was listed.
    pub partial: Option<WalkPartial>,
    /// Folders left unentered by name or by their cache tag, below the root and `/` separated;
    /// `.` for a root that is itself tagged. Hidden folders are not named.
    pub pruned: Vec<String>,
    /// How many files the walk listed.
    pub listed: usize,
    /// Build output folders left unentered that hold a `.md` file, or that the walk ran out of
    /// [`VAULT_SKIPPED_PROBE_MAX_ENTRIES`] before it could tell; below the root, `/` separated.
    pub skipped_with_notes: Vec<String>,
    /// Folders the walk entered and could not list, or listed only in part because one of their
    /// entries could not be read; below the root, `/` separated, `.` for the root. Their files
    /// are missing from the walk though they may be on disk.
    pub unreadable_folders: Vec<String>,
}

/// What a walk left out that a person or an agent must be told of: why it listed part of the
/// vault, and which build output folders it skipped hold notes. Empty when nothing was lost.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WalkNotice {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub partial: Option<WalkPartial>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub skipped_folders_with_notes: Vec<String>,
    /// [`WalkOutcome::met_unreadable_folder`], or a root that could not be listed; agents are not
    /// told it, and `is_empty` is about what they are told.
    #[serde(skip)]
    pub met_unreadable_folder: bool,
}

impl WalkNotice {
    pub fn is_empty(&self) -> bool {
        self.partial.is_none() && self.skipped_folders_with_notes.is_empty()
    }

    /// Whether the walk missed a folder by a limit or a refusal, not by its rule: a build output
    /// folder is left out on purpose.
    pub fn missed_a_folder(&self) -> bool {
        self.partial.is_some() || self.met_unreadable_folder
    }
}

impl WalkOutcome {
    pub fn notice(&self) -> WalkNotice {
        WalkNotice {
            partial: self.partial,
            skipped_folders_with_notes: self.skipped_with_notes.clone(),
            met_unreadable_folder: self.met_unreadable_folder(),
        }
    }

    /// Whether a folder the walk entered could not be listed whole.
    pub fn met_unreadable_folder(&self) -> bool {
        !self.unreadable_folders.is_empty()
    }
}

/// A child of a folder, as the walk reads it from the disk or from a held folder.
struct Child {
    /// `None` for a name that is not UTF-8: no note could be named by it.
    name: Option<String>,
    is_dir: bool,
    is_file: bool,
    entry: ChildEntry,
}

// Windows' listing entry carries the file's facts; boxing it would cost an allocation per entry of
// every walk, while these live only for one folder's listing.
#[cfg_attr(
    windows,
    expect(
        clippy::large_enum_variant,
        reason = "a folder's entries are held only while it is walked"
    )
)]
enum ChildEntry {
    Disk(DirEntry),
    Held(Option<FileStamp>),
}

struct Walker<'v> {
    /// The folder held in memory this walks, or `None` for the disk.
    held: Option<Arc<MemoryFolder>>,
    on_folder: &'v mut dyn FnMut(&Path),
    on_file: &'v mut dyn FnMut(WalkedFile<'_>),
    outcome: WalkOutcome,
    /// Names the look into build output folders may still read.
    probe_budget: usize,
}

/// Lists every file of the vault at `root` the rule admits, handing each to `on_file`, and each
/// folder the walk reads to `on_folder` before it reads it. Siblings are visited in byte order of
/// their names, so the files a partial walk lists do not depend on the file system. A link is
/// neither followed nor listed, and a name that is not UTF-8 is skipped: no note could be named by
/// it. A folder below the root that cannot be listed is skipped and named
/// ([`WalkOutcome::unreadable_folders`]); the root failing is an error.
pub fn walk_vault(
    root: &Path,
    on_folder: &mut dyn FnMut(&Path),
    on_file: &mut dyn FnMut(WalkedFile<'_>),
) -> io::Result<WalkOutcome> {
    let held = held_root(root)?;
    let start = if held.is_some() {
        root.to_path_buf()
    } else {
        verbatim_path(root).into_owned()
    };
    let mut walker = Walker::new(held, on_folder, on_file);
    walker.folder(&start, "", 0)?;
    Ok(walker.outcome)
}

/// The held folder `root` names, `None` for a disk path, or an error for a held folder no longer
/// held or a path inside one, which is no root.
fn held_root(root: &Path) -> io::Result<Option<Arc<MemoryFolder>>> {
    match held_at(root) {
        None => Ok(None),
        Some((Some(folder), relative)) if relative.is_empty() => Ok(Some(folder)),
        Some(_) => Err(io::Error::from(io::ErrorKind::NotFound)),
    }
}

/// One name in a folder of the vault.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ListedName {
    pub name: String,
    pub is_folder: bool,
}

/// The names of the one folder at `relative` below `root`, at most `most` of them, hidden ones too; a
/// link and a name that is not UTF-8 are left out. The caller has made sure the folder is inside.
pub(crate) fn list_names(root: &Path, relative: &str, most: usize) -> io::Result<Vec<ListedName>> {
    let held = held_root(root)?;
    let folder = if held.is_some() {
        root.join(relative)
    } else {
        verbatim_path(&root.join(relative)).into_owned()
    };
    let (mut on_folder, mut on_file) = (|_: &Path| {}, |_: WalkedFile<'_>| {});
    let walker = Walker::new(held, &mut on_folder, &mut on_file);
    let (children, _) = walker.children(&folder, relative, most)?;
    Ok(children
        .into_iter()
        .filter(|child| child.is_dir || child.is_file)
        .filter_map(|child| {
            Some(ListedName {
                name: child.name?,
                is_folder: child.is_dir,
            })
        })
        .collect())
}

/// [`walk_vault`] without the folders.
pub fn walk_vault_files(
    root: &Path,
    on_file: &mut dyn FnMut(WalkedFile<'_>),
) -> io::Result<WalkOutcome> {
    walk_vault(root, &mut |_| {}, on_file)
}

/// The walk of `sources/` alone, as [`walk_vault`] walks it inside the vault: the same rule, depth
/// counted from the root. The caller has made sure `sources` is a real folder of the vault.
pub(crate) fn walk_vault_sources(
    root: &Path,
    on_file: &mut dyn FnMut(WalkedFile<'_>),
) -> io::Result<WalkOutcome> {
    let mut on_folder = |_: &Path| {};
    let held = held_root(root)?;
    let start = if held.is_some() {
        root.join(VAULT_SOURCES_DIR)
    } else {
        verbatim_path(&root.join(VAULT_SOURCES_DIR)).into_owned()
    };
    let mut walker = Walker::new(held, &mut on_folder, on_file);
    walker.folder(&start, VAULT_SOURCES_DIR, 1)?;
    Ok(walker.outcome)
}

/// [`Walker::children`] read from the entries a folder's listing gives: no more than `most`, and
/// whether one of them could not be read. Such an entry is not skipped in silence, since it may be
/// a note; its folder is then listed in part, which the walk reports.
fn disk_children(
    entries: impl Iterator<Item = io::Result<DirEntry>>,
    most: usize,
) -> (Vec<Child>, bool) {
    let mut children = Vec::new();
    let mut cut = false;
    for entry in entries {
        if children.len() == most {
            break;
        }
        let Ok(entry) = entry else {
            cut = true;
            continue;
        };
        // `DirEntry::file_type` does not follow a link, so a link is neither.
        let kind = match entry.file_type() {
            Ok(kind) => Some(kind),
            // Gone since the folder was listed: nothing is missing.
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(_) => {
                cut = true;
                None
            }
        };
        children.push(Child {
            name: entry.file_name().into_string().ok(),
            is_dir: kind.is_some_and(|kind| kind.is_dir()),
            is_file: kind.is_some_and(|kind| kind.is_file()),
            entry: ChildEntry::Disk(entry),
        });
    }
    (children, cut)
}

impl<'v> Walker<'v> {
    fn new(
        held: Option<Arc<MemoryFolder>>,
        on_folder: &'v mut dyn FnMut(&Path),
        on_file: &'v mut dyn FnMut(WalkedFile<'_>),
    ) -> Self {
        Self {
            held,
            on_folder,
            on_file,
            outcome: WalkOutcome::default(),
            probe_budget: VAULT_SKIPPED_PROBE_MAX_ENTRIES,
        }
    }

    /// Whether the build output folder `dir` holds a `.md` file anywhere below it, by the walk's
    /// own reading of names (hidden names and links skipped), or might: `true` once the budget is
    /// spent. Each folder read is handed to `on_folder` first, so a listing kept while its folders
    /// are unchanged also keeps this answer. Iterative, so no depth of nesting costs the stack.
    fn holds_a_note(&mut self, dir: &Path, prefix: &str) -> bool {
        let mut pending = vec![(dir.to_path_buf(), prefix.to_string())];
        while let Some((dir, prefix)) = pending.pop() {
            (self.on_folder)(&plain_path(&dir));
            // One past the budget, so a folder that ends the budget is told from one that has more.
            let Ok((children, _)) = self.children(&dir, &prefix, self.probe_budget + 1) else {
                continue;
            };
            for child in children {
                if self.probe_budget == 0 {
                    return true;
                }
                self.probe_budget -= 1;
                let Some(name) = child.name else {
                    continue;
                };
                if vault_walk_skips_name(&name) {
                    continue;
                }
                if child.is_file && name.ends_with(".md") {
                    return true;
                }
                if child.is_dir {
                    pending.push((dir.join(&name), format!("{prefix}/{name}")));
                }
            }
        }
        false
    }

    /// The entries of the folder at `dir` (`prefix` below the root), links and other kinds too; no
    /// more than `most` are read, whichever the disk lists first. With them, whether an entry of
    /// the listing could not be read, so the folder was listed only in part.
    fn children(&self, dir: &Path, prefix: &str, most: usize) -> io::Result<(Vec<Child>, bool)> {
        if let Some(held) = &self.held {
            let children = held
                .children(prefix)
                .ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))?;
            let children = children
                .into_iter()
                .take(most)
                .map(|child| Child {
                    name: Some(child.name),
                    is_dir: child.kind == HeldKind::Folder,
                    is_file: child.kind == HeldKind::File,
                    entry: ChildEntry::Held(child.file.map(|file| file.stamp)),
                })
                .collect();
            return Ok((children, false));
        }
        Ok(disk_children(fs::read_dir(dir)?, most))
    }

    /// `dir` is `depth` folders below the root and `prefix` is its path there.
    fn folder(&mut self, dir: &Path, prefix: &str, depth: usize) -> io::Result<()> {
        (self.on_folder)(&plain_path(dir));
        let named = || {
            if prefix.is_empty() {
                ".".to_string()
            } else {
                prefix.to_string()
            }
        };
        let entries = match self.children(dir, prefix, usize::MAX) {
            Ok((entries, cut)) => {
                if cut {
                    self.outcome.unreadable_folders.push(named());
                }
                entries
            }
            Err(error) if depth == 0 => return Err(error),
            // Its files are left out, and the walk says a folder was: they may still be on disk.
            Err(_) => {
                self.outcome.unreadable_folders.push(named());
                return Ok(());
            }
        };
        // The tag prunes its folder whatever kind of entry it is, as `vault_walk_lists` judges.
        let tagged = entries
            .iter()
            .any(|child| child.name.as_deref() == Some(VAULT_CACHE_DIR_TAG));
        let mut children: Vec<(String, Child)> = entries
            .into_iter()
            .filter(|child| child.is_dir || child.is_file)
            .filter_map(|child| Some((child.name.clone()?, child)))
            .collect();
        if tagged {
            self.outcome.pruned.push(named());
            return Ok(());
        }
        children.sort_unstable_by(|left, right| left.0.cmp(&right.0));
        for (name, child) in children {
            if self.outcome.listed >= VAULT_WALK_MAX_ENTRIES {
                self.outcome.partial = Some(WalkPartial::Entries);
                return Ok(());
            }
            if vault_walk_skips_name(&name) {
                continue;
            }
            let relative = if prefix.is_empty() {
                name.clone()
            } else {
                format!("{prefix}/{name}")
            };
            if child.is_dir {
                if vault_walk_skips_folder(&name) {
                    if VAULT_BUILD_OUTPUT_FOLDERS.contains(&name.as_str())
                        && self.holds_a_note(&dir.join(&name), &relative)
                    {
                        self.outcome.skipped_with_notes.push(relative.clone());
                    }
                    self.outcome.pruned.push(relative);
                } else if depth >= VAULT_WALK_MAX_DEPTH {
                    self.outcome.partial.get_or_insert(WalkPartial::Depth);
                } else {
                    self.folder(&dir.join(&name), &relative, depth + 1)?;
                    if self.outcome.partial == Some(WalkPartial::Entries) {
                        return Ok(());
                    }
                }
            } else if let Some(kind) = walked_kind(&relative, &name) {
                let path: PathBuf = plain_path(&dir.join(&name)).into_owned();
                let entry = match &child.entry {
                    ChildEntry::Disk(entry) => WalkedEntry::Disk(entry),
                    ChildEntry::Held(Some(stamp)) => WalkedEntry::Held(*stamp),
                    ChildEntry::Held(None) => continue,
                };
                self.outcome.listed += 1;
                (self.on_file)(WalkedFile {
                    relative: &relative,
                    kind,
                    path: &path,
                    entry,
                });
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The same files held in memory and planted on disk walk alike, and each path is judged
    /// alike, so one copy of the walk's rules serves both.
    #[test]
    fn a_folder_held_in_memory_walks_and_judges_as_the_same_folder_on_disk() {
        let relatives = [
            "a.md",
            "notes/b.md",
            "notes/diagram.PNG",
            "notes/todo.txt",
            "sources/deck.pdf",
            "sources/brief.md",
            "build/c.md",
            "out/x.txt",
            "node_modules/pkg/f.md",
            ".git/g.md",
            "notes/.draft.md",
            "cache/CACHEDIR.TAG",
            "cache/h.md",
            "a/b/c/d/e/f/g/h/i/j/k/l/deep.md",
            "a/b/c/d/e/f/g/h/i/j/k/l/m/deeper.md",
        ];
        let vault = tempfile::tempdir().expect("vault");
        for relative in relatives {
            plant(vault.path(), relative);
        }
        let held = crate::MemoryFolder::new(
            relatives
                .iter()
                .map(|relative| crate::MemoryFileIn {
                    relative: (*relative).into(),
                    modified_ms: 1_750_000_000_000,
                    bytes: Some(b"x".to_vec()),
                })
                .collect(),
        )
        .expect("held");
        let (on_disk, disk_outcome) = listed(vault.path());
        let (in_memory, held_outcome) = listed(held.path());
        assert_eq!(in_memory, on_disk);
        assert_eq!(held_outcome, disk_outcome);
        for relative in relatives
            .iter()
            .copied()
            .chain(["gone.md", "notes", "cache/new.md"])
        {
            assert_eq!(
                vault_walk_lists(held.path(), relative),
                vault_walk_lists(vault.path(), relative),
                "{relative}"
            );
        }
        let mut sizes = Vec::new();
        walk_vault_files(held.path(), &mut |file| {
            sizes.push(file.size_and_modified_ms());
        })
        .expect("walk");
        assert!(
            sizes
                .iter()
                .all(|size| *size == Some((1, 1_750_000_000_000)))
        );
    }

    /// A flat build folder of many files costs the probe its budget, not a read of every entry.
    #[test]
    fn a_probed_folder_is_read_no_further_than_the_budget() {
        let vault = tempfile::tempdir().expect("vault");
        for at in 0..40 {
            plant(vault.path(), &format!("build/{at}.js"));
        }
        let held = crate::MemoryFolder::new(
            (0..40)
                .map(|at| crate::MemoryFileIn {
                    relative: format!("build/{at}.js"),
                    modified_ms: 1_750_000_000_000,
                    bytes: Some(b"x".to_vec()),
                })
                .collect(),
        )
        .expect("held");
        for root in [vault.path(), held.path()] {
            let (mut on_folder, mut on_file) = (|_: &Path| {}, |_: WalkedFile<'_>| {});
            let held = held_root(root).expect("a root");
            let mut walker = Walker::new(held, &mut on_folder, &mut on_file);
            let build = root.join("build");
            let read = |walker: &Walker<'_>, most| {
                walker
                    .children(&build, "build", most)
                    .expect("read")
                    .0
                    .len()
            };
            assert_eq!(read(&walker, 11), 11);
            assert_eq!(read(&walker, usize::MAX), 40);
            walker.probe_budget = 10;
            assert!(walker.holds_a_note(&build, "build"), "it might");
            walker.probe_budget = 40;
            assert!(!walker.holds_a_note(&build, "build"), "read whole: none");
        }
    }

    fn listed(root: &Path) -> (Vec<String>, WalkOutcome) {
        let mut found = Vec::new();
        let outcome = walk_vault_files(root, &mut |file| found.push(file.relative.to_string()))
            .expect("walk");
        (found, outcome)
    }

    fn plant(root: &Path, relative: &str) {
        let path = root.join(relative);
        fs::create_dir_all(path.parent().expect("parent")).expect("folder");
        fs::write(path, "x").expect("file");
    }

    #[test]
    fn every_skipped_folder_hidden_name_and_cache_tagged_folder_is_left_out_and_named() {
        let vault = tempfile::tempdir().expect("vault");
        let root = vault.path();
        for relative in [
            "a.md",
            "notes/b.md",
            "notes/diagram.PNG",
            "notes/todo.txt",
            "sources/deck.pdf",
            "sources/brief.md",
            "build/c.md",
            "dist/d.md",
            "out/e.md",
            "node_modules/pkg/f.md",
            ".git/g.md",
            "notes/.draft.md",
            "cache/CACHEDIR.TAG",
            "cache/h.md",
        ] {
            plant(root, relative);
        }
        let (found, outcome) = listed(root);
        assert_eq!(
            found,
            [
                "a.md",
                "notes/b.md",
                "notes/diagram.PNG",
                "sources/brief.md",
                "sources/deck.pdf"
            ]
        );
        assert_eq!(outcome.partial, None);
        assert_eq!(
            outcome.pruned,
            ["build", "cache", "dist", "node_modules", "out"]
        );
        // Each build output folder here holds a note, and is named for it; `node_modules` is not
        // looked into.
        assert_eq!(outcome.skipped_with_notes, ["build", "dist", "out"]);
        for relative in &found {
            assert!(vault_walk_lists(root, relative).is_some(), "{relative}");
        }
        for relative in [
            "build/c.md",
            "dist/d.md",
            "out/e.md",
            "node_modules/pkg/f.md",
            ".git/g.md",
            "notes/.draft.md",
            "cache/h.md",
            "notes/todo.txt",
        ] {
            assert_eq!(vault_walk_lists(root, relative), None, "{relative}");
        }
    }

    #[test]
    fn a_folder_past_the_depth_limit_is_left_out_and_the_walk_says_it_is_partial() {
        let vault = tempfile::tempdir().expect("vault");
        let root = vault.path();
        let deepest = (0..VAULT_WALK_MAX_DEPTH)
            .map(|level| format!("d{level}"))
            .collect::<Vec<_>>()
            .join("/");
        plant(root, &format!("{deepest}/kept.md"));
        plant(root, &format!("{deepest}/too-deep/left.md"));
        plant(root, "z.md");
        let (found, outcome) = listed(root);
        assert_eq!(found, [format!("{deepest}/kept.md"), "z.md".to_string()]);
        assert_eq!(outcome.partial, Some(WalkPartial::Depth));
        assert_eq!(
            vault_walk_lists(root, &format!("{deepest}/kept.md")),
            Some(WalkedKind::Note)
        );
        assert_eq!(
            vault_walk_lists(root, &format!("{deepest}/too-deep/left.md")),
            None
        );
    }

    #[test]
    fn a_walk_at_its_entry_budget_stops_at_the_same_file_every_time() {
        let vault = tempfile::tempdir().expect("vault");
        let root = vault.path();
        let mut walker_outcome = WalkOutcome {
            listed: VAULT_WALK_MAX_ENTRIES - 1,
            ..WalkOutcome::default()
        };
        plant(root, "b.md");
        plant(root, "a.md");
        let mut found = Vec::new();
        let mut on_folder = |_: &Path| {};
        let mut on_file = |file: WalkedFile<'_>| found.push(file.relative.to_string());
        let mut walker = Walker::new(None, &mut on_folder, &mut on_file);
        walker.outcome = std::mem::take(&mut walker_outcome);
        walker.folder(root, "", 0).expect("walk");
        let outcome = walker.outcome;
        assert_eq!(found, ["a.md"]);
        assert_eq!(outcome.partial, Some(WalkPartial::Entries));
        assert_eq!(outcome.listed, VAULT_WALK_MAX_ENTRIES);
    }

    #[test]
    fn a_build_output_folder_is_named_only_when_a_note_is_inside_it() {
        let vault = tempfile::tempdir().expect("vault");
        let root = vault.path();
        plant(root, "build/assets/app.js");
        plant(root, "dist/.cache/hidden.md");
        plant(root, "out/deep/er/still/notes.md");
        plant(root, "notes/build/kept-out.md");
        plant(root, "node_modules/pkg/README.md");
        let (_, outcome) = listed(root);
        assert_eq!(outcome.skipped_with_notes, ["notes/build", "out"]);
        assert_eq!(outcome.partial, None);
    }

    #[test]
    fn a_build_output_folder_too_large_to_look_through_is_named() {
        let vault = tempfile::tempdir().expect("vault");
        let root = vault.path();
        for index in 0..=VAULT_SKIPPED_PROBE_MAX_ENTRIES {
            plant(root, &format!("dist/chunk-{index}.js"));
        }
        let (_, outcome) = listed(root);
        assert_eq!(outcome.skipped_with_notes, ["dist"]);
    }

    /// An entry a listing could not read may be a note: the folder counts as listed in part, and
    /// the entries read with it are kept.
    #[test]
    fn an_entry_the_listing_could_not_read_marks_its_folder_listed_in_part() {
        let vault = tempfile::tempdir().expect("vault");
        plant(vault.path(), "a.md");
        let planted = std::iter::once(Err(io::Error::other("an entry that could not be read")));
        let (children, cut) = disk_children(
            fs::read_dir(vault.path()).expect("list").chain(planted),
            usize::MAX,
        );
        assert!(cut);
        assert_eq!(children.len(), 1);
        let (_, whole) = disk_children(fs::read_dir(vault.path()).expect("list"), usize::MAX);
        assert!(!whole);
    }

    /// A folder below the root that cannot be listed is named, and the rest is walked.
    #[cfg(unix)]
    #[test]
    fn a_folder_that_cannot_be_listed_is_named_and_the_rest_is_walked() {
        use std::os::unix::fs::PermissionsExt;
        let vault = tempfile::tempdir().expect("vault");
        let root = vault.path();
        plant(root, "a.md");
        plant(root, "notes/b.md");
        plant(root, "z/c.md");
        let notes = root.join("notes");
        fs::set_permissions(&notes, fs::Permissions::from_mode(0o000)).expect("lock");
        let walked = walk_vault_files(root, &mut |_| {});
        let readable_anyway = fs::read_dir(&notes).is_ok();
        fs::set_permissions(&notes, fs::Permissions::from_mode(0o755)).expect("unlock");
        if readable_anyway {
            // This process reads a folder with no permission bits (root): nothing to plant.
            return;
        }
        let outcome = walked.expect("walk");
        assert_eq!(outcome.unreadable_folders, ["notes"]);
        assert!(outcome.notice().missed_a_folder());
        assert_eq!(outcome.listed, 2);
        let (found, whole) = listed(root);
        assert_eq!(found, ["a.md", "notes/b.md", "z/c.md"]);
        assert!(whole.unreadable_folders.is_empty());
    }

    #[test]
    fn the_skipped_list_is_the_package_manager_s_folder_and_the_build_output_folders() {
        let mut union = vec!["node_modules"];
        union.extend(VAULT_BUILD_OUTPUT_FOLDERS);
        assert_eq!(union, VAULT_SKIPPED_FOLDERS);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_neither_followed_nor_listed_and_a_path_through_one_is_not_listed() {
        let vault = tempfile::tempdir().expect("vault");
        let outside = tempfile::tempdir().expect("outside");
        let root = vault.path();
        plant(outside.path(), "secret.md");
        std::os::unix::fs::symlink(outside.path(), root.join("linked")).expect("link");
        std::os::unix::fs::symlink(outside.path().join("secret.md"), root.join("note.md"))
            .expect("file link");
        // A tag that is itself a link still prunes its folder, as the path check judges it.
        plant(root, "tagged/x.md");
        std::os::unix::fs::symlink(
            outside.path().join("secret.md"),
            root.join("tagged/CACHEDIR.TAG"),
        )
        .expect("tag link");
        let (found, outcome) = listed(root);
        assert_eq!(outcome.pruned, ["tagged"]);
        assert_eq!(vault_walk_lists(root, "tagged/x.md"), None);
        assert!(found.is_empty(), "{found:?}");
        assert_eq!(vault_walk_lists(root, "linked/secret.md"), None);
        assert_eq!(vault_walk_lists(root, "note.md"), None);
        assert_eq!(
            vault_walk_lists(root, "new/folder/note.md"),
            Some(WalkedKind::Note)
        );
    }
}
