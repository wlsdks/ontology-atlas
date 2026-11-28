//! Real paths (links resolved) and the lexical questions asked of them.

use std::borrow::Cow;
use std::io;
use std::path::{Component, Path, PathBuf};

/// The path with every link resolved. On Windows the result has no `\\?\` prefix, so it prints
/// and compares as Node's `realpathSync` does, except where dropping it would name another file:
/// a path longer than `MAX_PATH`, or one with a part Windows reads as a device or trims (`con.md`,
/// `notes.`). [`is_within`] and [`segments_below`] read both spellings as one place.
pub fn real_path(path: &Path) -> io::Result<PathBuf> {
    dunce::canonicalize(path)
}

/// `path` with a `\\?\C:\` or `\\?\UNC\server\share` root written `C:\` or
/// `\\server\share`, so a real path that kept its verbatim prefix compares with one that did not.
/// Elsewhere, and for every other path, the path itself.
fn comparable(path: &Path) -> Cow<'_, Path> {
    #[cfg(windows)]
    {
        use std::ffi::OsString;
        use std::path::Prefix;

        let mut parts = path.components();
        let Some(Component::Prefix(prefix)) = parts.next() else {
            return Cow::Borrowed(path);
        };
        let plain: OsString = match prefix.kind() {
            Prefix::VerbatimDisk(letter) => format!("{}:", char::from(letter)).into(),
            Prefix::VerbatimUNC(server, share) => {
                let mut root = OsString::from("\\\\");
                root.push(server);
                root.push("\\");
                root.push(share);
                root
            }
            _ => return Cow::Borrowed(path),
        };
        let mut spelled = PathBuf::from(plain);
        for part in parts {
            spelled.push(part.as_os_str());
        }
        Cow::Owned(spelled)
    }
    #[cfg(not(windows))]
    {
        Cow::Borrowed(path)
    }
}

/// Whether `path` is `root` or lies below it, part by part (so `/a/bc` is not inside `/a/b`),
/// comparing letters exactly. A vault is confined this way on every platform: the vault's
/// parent folder may hold siblings whose names differ from the vault's only in case, and
/// `../VAULT/notes` must not reach one. On Windows a root and a path that differ only in a
/// verbatim prefix are one place.
pub fn is_within(root: &Path, path: &Path) -> bool {
    comparable(path).starts_with(comparable(root))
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
        fold(&comparable(path)).starts_with(&fold(&comparable(root)))
    }
    #[cfg(not(windows))]
    {
        is_within(root, path)
    }
}

/// The parts of `path` below `root`, or `None` when it is not below it. On Windows a verbatim
/// prefix on one and not the other does not matter.
pub fn segments_below(root: &Path, path: &Path) -> Option<Vec<String>> {
    let path = comparable(path);
    let root = comparable(root);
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
