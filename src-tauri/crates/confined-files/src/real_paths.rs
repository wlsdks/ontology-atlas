//! Real paths (links resolved) and the lexical questions asked of them.

use std::io;
use std::path::{Component, Path, PathBuf};

use crate::confined_root::resolve_path;
use crate::literal_path::{literal_path, plain_path};

/// The path with every link resolved. On Windows the result has no `\\?\` prefix, so it prints
/// and compares as Node's `realpathSync` does, except where dropping it would name another file:
/// a path longer than `MAX_PATH`, or one with a part Windows reads as a device or trims (`con.md`,
/// `notes.`). [`is_within`] and [`segments_below`] read both spellings as one place.
pub fn real_path(path: &Path) -> io::Result<PathBuf> {
    dunce::canonicalize(literal_path(path))
}

/// As many links as a path may lead through before it counts as one that leads nowhere.
const MOST_LINKS: usize = 40;

/// Through every link, of which the last may lead to what is not there yet: a write would make it there. `None` for one that leads round
/// to itself.
pub fn where_it_leads(path: &Path) -> Option<PathBuf> {
    let mut path = path.to_path_buf();
    for _ in 0..MOST_LINKS {
        let mut missing = Vec::new();
        let mut there = path.as_path();
        let real = loop {
            if let Ok(real) = real_path(there) {
                break real;
            }
            if there.is_symlink() {
                let link = std::fs::read_link(there).ok()?;
                let parent = real_path(there.parent()?).ok()?;
                break parent.join(link);
            }
            missing.push(there.file_name()?.to_owned());
            there = there.parent()?;
        };
        let is_a_link = there.is_symlink() && real_path(there).is_err();
        let whole = missing
            .iter()
            .rev()
            .fold(real, |path, name| path.join(name));
        if !is_a_link {
            return Some(whole);
        }
        path = resolve_path(Path::new("/"), &whole);
    }
    None
}

/// Whether `path` is `root` or lies below it, part by part (so `/a/bc` is not inside `/a/b`),
/// comparing letters exactly. A vault is confined this way on every platform: the vault's
/// parent folder may hold siblings whose names differ from the vault's only in case, and
/// `../VAULT/notes` must not reach one. On Windows a root and a path that differ only in a
/// verbatim prefix are one place.
pub fn is_within(root: &Path, path: &Path) -> bool {
    plain_path(path).starts_with(plain_path(root))
}

/// Whether `path`, a real path when it was taken, now leads to another place. One that leads nowhere
/// does not: that is a missing folder, which its reader says by itself.
pub(crate) fn leads_elsewhere(path: &Path) -> bool {
    real_path(path).is_ok_and(|real| plain_path(&real) != plain_path(path))
}

/// Whether both paths lead to one folder, however each is spelled: macOS gives a folder a second
/// real path below `/System/Volumes/Data`, which resolving links does not undo.
pub fn is_same_folder(one: &Path, other: &Path) -> bool {
    plain_path(one) == plain_path(other)
        || folder_identity(one).is_some_and(|found| folder_identity(other) == Some(found))
}

#[cfg(unix)]
fn folder_identity(folder: &Path) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    let metadata = std::fs::metadata(folder).ok()?;
    Some((metadata.dev(), metadata.ino()))
}

/// Windows gives a folder one real path, so the comparison of the paths is enough.
#[cfg(not(unix))]
fn folder_identity(_folder: &Path) -> Option<(u64, u64)> {
    None
}

/// The home folder the operating system records for this account, whatever the environment says.
#[cfg(unix)]
pub fn recorded_home_folder() -> Option<PathBuf> {
    let account = nix::unistd::User::from_uid(nix::unistd::Uid::current());
    account.ok().flatten().map(|account| account.dir)
}

#[cfg(windows)]
pub fn recorded_home_folder() -> Option<PathBuf> {
    dirs::home_dir()
}

/// Whether `top`, which Git named as the top of `folder`'s repository, is that. Git also names a
/// folder that the repository's own settings point at (`core.worktree`), wherever it lies, and a
/// repository may come from anyone: so the top holds the `.git` entry and `folder` lies in it.
pub fn is_repository_top_of(top: &Path, folder: &Path) -> bool {
    literal_path(&top.join(".git")).exists()
        && real_path(folder)
            .is_ok_and(|real| real.ancestors().any(|above| is_same_folder(above, top)))
}

/// Whether the repository Git found for the checkout `top` knows it. The one line of a `.git` file, or
/// one file and a few links in a `.git` folder, may name any repository on this computer. `own` is the
/// Git folder of the checkout, `shared` the one all its worktrees share, and `named` the checkout that
/// `core.worktree` names, as a submodule's does.
pub fn is_checkout_of(top: &Path, own: &Path, shared: &Path, named: Option<&str>) -> bool {
    let is_folder = |path: &Path| {
        std::fs::symlink_metadata(literal_path(path)).is_ok_and(|there| there.is_dir())
    };
    // Where these are links, a new branch is written into the repository they lead to.
    if !["objects", "refs"]
        .iter()
        .all(|part| is_folder(&shared.join(part)))
    {
        return false;
    }
    if is_same_folder(own, shared) {
        return is_folder(&top.join(".git"))
            || named.is_some_and(|named| is_same_folder(&shared.join(named), top));
    }
    let is_kept_there = own
        .parent()
        .is_some_and(|entries| is_same_folder(entries, &shared.join("worktrees")));
    let entry = own.join("gitdir");
    let entry = literal_path(&entry);
    // A pipe there would hold the read for ever.
    is_kept_there
        && std::fs::symlink_metadata(&entry).is_ok_and(|there| there.is_file())
        && std::fs::read_to_string(&entry).is_ok_and(|line| {
            let checkout = own.join(line.trim_end());
            checkout
                .parent()
                .is_some_and(|checkout| is_same_folder(checkout, top))
        })
}

/// Removes `folder` where it is a folder that holds nothing. One that holds anything, and what is no
/// folder, stays and is an error.
pub fn remove_empty_folder(folder: &Path) -> io::Result<()> {
    std::fs::remove_dir(literal_path(folder))
}

/// No `.git` in `folder` or in any folder above it. One that cannot be looked for counts as there.
pub fn has_no_git_entry(folder: &Path) -> bool {
    folder.ancestors().all(|above| {
        matches!(
            std::fs::symlink_metadata(literal_path(&above.join(".git"))),
            Err(error) if error.kind() == io::ErrorKind::NotFound
        )
    })
}

/// [`is_within`] with Windows comparing letters without regard to case, as `path.win32.relative`
/// does for the scan-root and evidence-read checks. Elsewhere it is [`is_within`].
pub fn is_within_folding_case(root: &Path, path: &Path) -> bool {
    #[cfg(windows)]
    {
        let fold = |candidate: &Path| -> Vec<String> {
            candidate
                .components()
                .map(|part| part.as_os_str().to_string_lossy().to_lowercase())
                .collect()
        };
        fold(&plain_path(path)).starts_with(&fold(&plain_path(root)))
    }
    #[cfg(not(windows))]
    {
        is_within(root, path)
    }
}

/// The parts of `path` below `root`, or `None` when it is not below it. On Windows a verbatim
/// prefix on one and not the other does not matter.
pub fn segments_below(root: &Path, path: &Path) -> Option<Vec<String>> {
    let path = plain_path(path);
    let root = plain_path(root);
    let relative = path.strip_prefix(&root).ok()?;
    Some(
        relative
            .components()
            .filter_map(|part| match part {
                Component::Normal(name) => Some(name.to_string_lossy().into_owned()),
                _ => None,
            })
            .collect(),
    )
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use super::*;

    #[test]
    fn inside_means_below_by_whole_parts() {
        assert!(is_within(Path::new("/a/b"), Path::new("/a/b")));
        assert!(is_within(Path::new("/a/b"), Path::new("/a/b/c/d")));
        assert!(!is_within(Path::new("/a/b"), Path::new("/a/bc")));
        assert!(!is_within(Path::new("/a/b"), Path::new("/a")));
        assert!(!is_within(Path::new("/a/b"), Path::new("/a/B/c")));
    }

    #[test]
    fn the_parts_below_a_root_exclude_the_root_itself() {
        assert_eq!(
            segments_below(Path::new("/v"), Path::new("/v/sources/a.md")),
            Some(vec!["sources".to_string(), "a.md".to_string()])
        );
        assert_eq!(
            segments_below(Path::new("/v"), Path::new("/v")),
            Some(vec![])
        );
        assert_eq!(segments_below(Path::new("/v"), Path::new("/w/x")), None);
    }
}

/// On Windows the vault compares exactly and the scan and evidence checks fold case.
#[cfg(test)]
#[cfg(windows)]
mod windows_tests {
    use super::*;

    #[test]
    fn a_vault_compares_letters_exactly_and_a_scan_root_does_not() {
        let vault = Path::new("C:\\parent\\vault");
        let sibling = Path::new("C:\\parent\\VAULT\\notes");
        assert!(!is_within(vault, sibling));
        assert!(is_within_folding_case(vault, sibling));
        assert!(!is_within_folding_case(
            vault,
            Path::new("C:\\parent\\vault2")
        ));
        assert_eq!(segments_below(vault, sibling), None);
    }

    /// `canonicalize` keeps `\\?\` on a path longer than `MAX_PATH` or with a device-named part,
    /// so a file below a vault whose own real path has no prefix is still below it.
    #[test]
    fn a_verbatim_real_path_is_below_a_plain_root_and_the_other_way_round() {
        let root = Path::new("C:\\work\\vault");
        let deep = Path::new("\\\\?\\C:\\work\\vault\\deep\\x.md");
        assert!(is_within(root, deep));
        assert!(is_within_folding_case(root, deep));
        assert_eq!(
            segments_below(root, deep),
            Some(vec!["deep".to_string(), "x.md".to_string()])
        );
        assert!(is_within(
            Path::new("\\\\?\\C:\\work\\vault"),
            Path::new("C:\\work\\vault\\elements\\con.md")
        ));
        assert!(is_within(
            Path::new("\\\\server\\share\\vault"),
            Path::new("\\\\?\\UNC\\server\\share\\vault\\a.md")
        ));
        assert!(!is_within(root, Path::new("\\\\?\\C:\\work\\vault2\\a.md")));
        assert!(!is_within(root, Path::new("\\\\?\\D:\\work\\vault\\a.md")));
    }
}
