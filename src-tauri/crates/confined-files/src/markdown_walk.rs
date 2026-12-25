//! Every Markdown file of a vault, listed once by the vault walk in an order that does not depend
//! on the file system.

use std::cmp::Ordering;
use std::path::{Path, PathBuf};

use crate::composed_name::composed_name;
use crate::literal_path::{literal_path, plain_path};
use crate::real_paths::real_path;
use crate::slug_rules::VAULT_SOURCES_DIR;
use crate::source_probes::{SourceProbes, WalkNotes};
use crate::vault_root::ConfinedPath;
use crate::vault_walk::{
    WalkNotice, WalkOutcome, WalkedFile, WalkedKind, walk_vault, walk_vault_files,
    walk_vault_sources,
};

/// Compares as JavaScript's default `Array.prototype.sort` does: by UTF-16 code unit. It differs
/// from the byte order of UTF-8 for characters beyond U+FFFF against those from U+E000 up.
pub fn utf16_order(left: &str, right: &str) -> Ordering {
    left.encode_utf16().cmp(right.encode_utf16())
}

/// The absolute path of every note of the vault, as the one vault walk lists them
/// ([`walk_vault`]): no hidden name, no skipped or cache-tagged folder, nothing deeper than its
/// limit and nothing under `sources/`, sorted by UTF-16 code unit of the whole path.
///
/// Every consumer (the document cache, the breadth-first path search, list order) inherits this
/// order, so it is fixed here once. A root that cannot be listed lists nothing.
pub(crate) fn list_markdown_files(root: &Path) -> Vec<ConfinedPath> {
    let mut found: Vec<PathBuf> = Vec::new();
    let _ = walk_vault_files(root, &mut |file| {
        if file.kind == WalkedKind::Note {
            found.push(file.path.to_path_buf());
        }
    });
    sort_utf16(&mut found);
    found.into_iter().map(ConfinedPath::new).collect()
}

/// [`list_markdown_files`] from a walk that hands every other file it lists to `on_other`, so a
/// caller that needs both walks the vault once. A root that cannot be listed is the error.
pub(crate) fn list_markdown_files_and_others(
    root: &Path,
    on_other: &mut dyn FnMut(WalkedFile<'_>),
) -> std::io::Result<(Vec<ConfinedPath>, WalkOutcome)> {
    let mut found: Vec<PathBuf> = Vec::new();
    let outcome = walk_vault_files(root, &mut |file| {
        if file.kind == WalkedKind::Note {
            found.push(file.path.to_path_buf());
        } else {
            on_other(file);
        }
    })?;
    sort_utf16(&mut found);
    Ok((found.into_iter().map(ConfinedPath::new).collect(), outcome))
}

/// [`list_markdown_files`], with every folder the walk read noted as it was before it was read,
/// and what the walk left out that its reader must be told of. A folder's times move when a name in it comes, goes
/// or is renamed, so while every noted folder is as it was the listing is too: which files a folder
/// holds is all the walk reads of it.
///
/// A folder the walk could not list (a disk error, too many open files) can read again with no
/// time moved, so a listing that missed one, the root included, never holds and the next call
/// walks again. A root that could not be listed lists nothing and says a folder was missed.
pub(crate) fn list_markdown_files_noting_folders(
    root: &Path,
) -> (Vec<ConfinedPath>, SourceProbes, WalkNotice) {
    let mut folders = WalkNotes::new();
    let mut found: Vec<PathBuf> = Vec::new();
    let walked = walk_vault(root, &mut |folder| folders.note(folder), &mut |file| {
        if file.kind == WalkedKind::Note {
            found.push(file.path.to_path_buf());
        }
    });
    let notice = walked.map_or_else(
        |_| WalkNotice {
            met_unreadable_folder: true,
            ..WalkNotice::default()
        },
        |outcome| outcome.notice(),
    );
    if notice.met_unreadable_folder {
        folders.vouch_for_nothing();
    }
    sort_utf16(&mut found);
    (
        found.into_iter().map(ConfinedPath::new).collect(),
        folders.into_probes(),
        notice,
    )
}

/// [`list_markdown_files_noting_folders`] of a root that may not be listed.
pub(crate) fn unlisted() -> (Vec<ConfinedPath>, SourceProbes, WalkNotice) {
    let mut folders = WalkNotes::new();
    folders.vouch_for_nothing();
    let notice = WalkNotice {
        met_unreadable_folder: true,
        ..WalkNotice::default()
    };
    (Vec::new(), folders.into_probes(), notice)
}

/// The absolute path of every `.md` file below the vault's `sources/` folder, for a check that
/// asks what a raw source claims to be, walked by the vault walk's own rule.
///
/// `sources` itself must be a real folder of the vault: a vault whose `sources` is a link (to `/`,
/// to `../..`) lists nothing, because the walk would otherwise leave the vault and the caller would
/// read every Markdown file it met. The script server walks only a real directory too.
pub(crate) fn list_raw_source_markdown(root: &Path) -> Vec<ConfinedPath> {
    list_raw_source_files(root, |name| name.ends_with(".md"))
        .into_iter()
        .map(ConfinedPath::new)
        .collect()
}

/// The vault-relative path (`sources/...`, `/` separators, composed) of every file under
/// `sources/`, in UTF-16 order, by the same walk. Two files of one name are listed as often.
pub(crate) fn list_raw_source_paths(root: &Path) -> RawSourceListing {
    let mut paths: Vec<String> = Vec::new();
    let mut is_whole = true;
    if is_real_folder_of(root, &root.join(VAULT_SOURCES_DIR)) {
        let walked = walk_vault_sources(root, &mut |file| {
            paths.push(composed_name(file.relative).into_owned());
        });
        is_whole = walked.is_ok_and(|outcome| !outcome.notice().missed_a_folder());
    }
    paths.sort_by(|left, right| utf16_order(left, right));
    RawSourceListing { paths, is_whole }
}

/// The files met under `sources/`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawSourceListing {
    pub paths: Vec<String>,
    is_whole: bool,
}

impl RawSourceListing {
    /// Of a vault that may not be read.
    pub(crate) fn unread() -> Self {
        Self {
            paths: Vec::new(),
            is_whole: false,
        }
    }

    /// Every file there; `None` when a folder could not be read or passed the walk's limits, so a
    /// path that is not listed may be there all the same.
    pub fn whole(self) -> Option<Vec<String>> {
        self.is_whole.then_some(self.paths)
    }
}

fn list_raw_source_files(root: &Path, keeps_name: impl Fn(&str) -> bool) -> Vec<PathBuf> {
    let sources = root.join(VAULT_SOURCES_DIR);
    if !is_real_folder_of(root, &sources) {
        return Vec::new();
    }
    let mut found: Vec<PathBuf> = Vec::new();
    let _ = walk_vault_sources(root, &mut |file| {
        let name = file.relative.rsplit('/').next().unwrap_or(file.relative);
        if keeps_name(name) {
            found.push(file.path.to_path_buf());
        }
    });
    sort_utf16(&mut found);
    found
}

/// Whether `folder` is a folder that is not a link and sits directly in `root` as spelled: its own
/// entry is a directory (`lstat`, so a link to a folder is not one), and its real path is the real
/// path of `root` followed by the same name, which also refuses a junction (Windows shows one as a
/// folder) and a case-folded spelling.
fn is_real_folder_of(root: &Path, folder: &Path) -> bool {
    let is_directory = std::fs::symlink_metadata(literal_path(folder))
        .is_ok_and(|entry| entry.file_type().is_dir());
    if !is_directory {
        return false;
    }
    let (Ok(real_root), Ok(real_folder)) = (real_path(root), real_path(folder)) else {
        return false;
    };
    folder
        .file_name()
        .is_some_and(|name| plain_path(&real_folder) == plain_path(&real_root).join(name))
}

/// Sorts `paths` by UTF-16 code unit. The byte order of UTF-8 is the same order unless a path holds
/// a character from U+E000 up to U+FFFF (which UTF-16 puts after the astral characters that UTF-8
/// puts after it), so the common listing is sorted as bytes; one that has such a character is
/// sorted on keys of UTF-16 units made once per path.
fn sort_utf16(paths: &mut [PathBuf]) {
    let beyond_astral_lead = |path: &PathBuf| {
        path.to_string_lossy()
            .chars()
            .any(|character| ('\u{e000}'..='\u{ffff}').contains(&character))
    };
    if paths.iter().any(beyond_astral_lead) {
        paths
            .sort_by_cached_key(|path| path.to_string_lossy().encode_utf16().collect::<Vec<u16>>());
    } else {
        paths.sort_unstable_by(|left, right| {
            left.as_os_str()
                .as_encoded_bytes()
                .cmp(right.as_os_str().as_encoded_bytes())
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A link at `sources` hands the walk a folder outside the vault: nothing is listed, whether
    /// it leads to a folder beside the vault or to the vault's own parent, and a real `sources`
    /// is listed without following the links inside it.
    #[cfg(unix)]
    #[test]
    fn a_sources_link_is_not_walked_and_a_real_sources_folder_is_without_its_links() {
        let base = tempfile::tempdir().expect("temp dir");
        let real = std::fs::canonicalize(base.path()).expect("real");
        let vault = real.join("vault");
        let outside = real.join("outside");
        std::fs::create_dir_all(&vault).expect("vault");
        std::fs::create_dir_all(outside.join("deep")).expect("outside");
        std::fs::write(outside.join("leak.md"), "kind: capability\n").expect("leak");
        std::fs::write(outside.join("deep/more.md"), "kind: capability\n").expect("more");
        for target in [&outside, &real] {
            std::os::unix::fs::symlink(target, vault.join("sources")).expect("link");
            assert!(list_raw_source_markdown(&vault).is_empty(), "{target:?}");
            std::fs::remove_file(vault.join("sources")).expect("unlink");
        }
        std::fs::create_dir_all(vault.join("sources/notes")).expect("sources");
        std::fs::write(vault.join("sources/notes/a.md"), "a").expect("a");
        std::os::unix::fs::symlink(outside.join("leak.md"), vault.join("sources/linked.md"))
            .expect("file link");
        std::os::unix::fs::symlink(&outside, vault.join("sources/linked-folder"))
            .expect("folder link");
        let listed: Vec<PathBuf> = list_raw_source_markdown(&vault)
            .iter()
            .map(|file| file.as_path().to_path_buf())
            .collect();
        assert_eq!(listed, [vault.join("sources/notes/a.md")]);
    }

    #[test]
    fn the_byte_sort_and_the_unit_sort_agree_unless_a_path_holds_a_character_from_u_e000_up() {
        let sorted = |names: &[&str]| {
            let mut paths: Vec<PathBuf> = names.iter().map(PathBuf::from).collect();
            sort_utf16(&mut paths);
            paths
                .iter()
                .map(|path| path.to_string_lossy().into_owned())
                .collect::<Vec<_>>()
        };
        let by_units = |names: &[&str]| {
            let mut names: Vec<String> = names.iter().map(ToString::to_string).collect();
            names.sort_by(|left, right| utf16_order(left, right));
            names
        };
        for names in [
            vec!["b/a.md", "a/b.md", "a b/c.md", "a-c/d.md", "a/b/c.md"],
            vec!["\u{1F600}.md", "z.md", "\u{FF5E}.md", "\u{D7FF}.md"],
            vec!["\u{1F600}/a.md", "\u{AC00}/a.md", "caf\u{e9}.md", "cafe.md"],
        ] {
            assert_eq!(sorted(&names), by_units(&names), "{names:?}");
        }
    }

    #[test]
    fn the_order_is_utf16_not_utf8() {
        // U+FF5E (a BMP letter above the surrogates) sorts after U+1F600 in UTF-16 and before it
        // in UTF-8.
        let emoji = "\u{1F600}";
        let fullwidth = "\u{FF5E}";
        assert_eq!(utf16_order(emoji, fullwidth), Ordering::Less);
        assert_eq!(emoji.cmp(fullwidth), Ordering::Greater);
        assert_eq!(utf16_order("a/b", "a b"), Ordering::Greater);
    }
}
