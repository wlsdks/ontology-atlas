//! The spelling of a path Windows opens as written.
//!
//! Win32 rewrites a path before the file system sees it (Microsoft, "File path formats on Windows
//! systems", "Normalize the path"): a part named like a device (`con.md`, `aux`, `com1.txt`) opens
//! the device, and the dots and spaces that end a part are cut, so `notes.` opens `notes`. A
//! `\\?\` path skips that rewriting. Node opens every path that way (`path.toNamespacedPath`), so a
//! vault file Git or Node made under such a name is a file to it; with the same spelling the
//! server reads, renames and deletes that file and never the device or a neighbour.
//!
//! Only a path that needs it is respelled, and only on Windows: every other path is given to the
//! system as it was, which keeps the spelling answers print and links resolve the same.

use std::borrow::Cow;
use std::path::Path;

#[cfg(windows)]
use crate::plain_parts::is_device_name;

/// `path` spelled `\\?\C:\...` or `\\?\UNC\server\share\...` when it is absolute and one of its
/// parts is named like a device or ends in a dot or a space; `path` itself otherwise. The `.` and
/// `..` parts are folded first, as Win32 folds them, since a `\\?\` path keeps them as names.
pub(crate) fn literal_path(path: &Path) -> Cow<'_, Path> {
    #[cfg(windows)]
    {
        windows_spelling(path, Respell::WhereRewritten).map_or(Cow::Borrowed(path), Cow::Owned)
    }
    #[cfg(not(windows))]
    {
        Cow::Borrowed(path)
    }
}

/// `path` spelled with `\\?\` whatever its parts, for the root of a walk: every folder below it is
/// then listed by its own name, a folder called `aux` or `notes.` too. [`plain_path`] gives a found
/// path the spelling the rest of the server keeps. `path` itself elsewhere.
pub(crate) fn verbatim_path(path: &Path) -> Cow<'_, Path> {
    #[cfg(windows)]
    {
        windows_spelling(path, Respell::Always).map_or(Cow::Borrowed(path), Cow::Owned)
    }
    #[cfg(not(windows))]
    {
        Cow::Borrowed(path)
    }
}

/// `path` with a `\\?\C:\` or `\\?\UNC\server\share` root written `C:\` or `\\server\share`, the
/// spelling Node prints and the server keeps; [`literal_path`] puts the prefix back where a file
/// needs it. A real path that kept its prefix then compares with one that did not. Elsewhere,
/// and for every other path, the path itself.
pub(crate) fn plain_path(path: &Path) -> Cow<'_, Path> {
    #[cfg(windows)]
    {
        use std::ffi::OsString;
        use std::path::{Component, PathBuf, Prefix};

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

#[cfg(windows)]
#[derive(Clone, Copy, PartialEq, Eq)]
enum Respell {
    WhereRewritten,
    Always,
}

/// Whether Win32 would open a part as something other than the name it has.
#[cfg(windows)]
fn is_rewritten_part(part: &str) -> bool {
    part.ends_with('.') || part.ends_with(' ') || is_device_name(part)
}

#[cfg(windows)]
fn windows_spelling(path: &Path, respell: Respell) -> Option<std::path::PathBuf> {
    use std::ffi::{OsStr, OsString};
    use std::path::{Component, Prefix};

    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return None;
    };
    let mut spelled: OsString = match prefix.kind() {
        Prefix::Disk(letter) => format!("\\\\?\\{}:", char::from(letter)).into(),
        Prefix::UNC(server, share) => {
            let mut root = OsString::from("\\\\?\\UNC\\");
            root.push(server);
            root.push("\\");
            root.push(share);
            root
        }
        // A `\\?\` or `\\.\` path is opened as written already.
        _ => return None,
    };
    // `C:notes` is relative to the drive's own folder, which only Win32 knows.
    if parts.next() != Some(Component::RootDir) {
        return None;
    }
    let mut names: Vec<&OsStr> = Vec::new();
    for part in parts {
        match part {
            Component::Normal(name) => names.push(name),
            Component::ParentDir => {
                names.pop();
            }
            Component::CurDir => {}
            Component::Prefix(_) | Component::RootDir => return None,
        }
    }
    if respell == Respell::WhereRewritten
        && !names
            .iter()
            .any(|name| is_rewritten_part(&name.to_string_lossy()))
    {
        return None;
    }
    if names.is_empty() {
        spelled.push("\\");
    }
    for name in names {
        spelled.push("\\");
        spelled.push(name);
    }
    Some(spelled.into())
}

#[cfg(test)]
#[cfg(not(windows))]
mod tests {
    use super::*;

    #[test]
    fn a_path_is_given_to_the_system_as_it_is_off_windows() {
        for path in [
            "/v/elements/con.md",
            "/v/notes.",
            "/v/a/../b.md",
            "C:\\v\\con.md",
        ] {
            assert!(matches!(literal_path(Path::new(path)), Cow::Borrowed(_)));
        }
    }
}

#[cfg(test)]
#[cfg(windows)]
mod windows_tests {
    use super::*;

    #[test]
    fn a_device_named_or_trimmed_part_is_spelled_so_windows_opens_it_as_written() {
        let respelled = |path: &str| literal_path(Path::new(path)).into_owned();
        assert_eq!(
            respelled("C:\\v\\elements\\con.md"),
            Path::new("\\\\?\\C:\\v\\elements\\con.md")
        );
        assert_eq!(
            respelled("C:/v/elements/AUX"),
            Path::new("\\\\?\\C:\\v\\elements\\AUX")
        );
        assert_eq!(
            respelled("C:\\v\\com1 .txt"),
            Path::new("\\\\?\\C:\\v\\com1 .txt")
        );
        assert_eq!(
            respelled("C:\\v\\trailing-dot.md."),
            Path::new("\\\\?\\C:\\v\\trailing-dot.md.")
        );
        assert_eq!(
            respelled("C:\\v\\folder. \\a.md"),
            Path::new("\\\\?\\C:\\v\\folder. \\a.md")
        );
        assert_eq!(
            respelled("C:\\v\\x\\..\\.\\nul.md"),
            Path::new("\\\\?\\C:\\v\\nul.md")
        );
        // Three dots end in a dot: Win32 would cut them to an empty name.
        assert_eq!(
            respelled("C:\\v\\...\\x"),
            Path::new("\\\\?\\C:\\v\\...\\x")
        );
        assert_eq!(
            respelled("\\\\server\\share\\v\\prn.md"),
            Path::new("\\\\?\\UNC\\server\\share\\v\\prn.md")
        );
    }

    #[test]
    fn a_path_with_plain_parts_a_relative_path_and_a_verbatim_one_are_left_as_they_are() {
        for path in [
            "C:\\v\\elements\\console.md",
            "C:\\v\\com10.md",
            "C:\\v\\a.con.md",
            "C:con.md",
            "elements\\con.md",
            "\\\\?\\C:\\v\\con.md",
            "\\\\.\\CON",
        ] {
            assert!(
                matches!(literal_path(Path::new(path)), Cow::Borrowed(_)),
                "{path}"
            );
        }
    }

    /// A file made through the `\\?\` spelling, as Git and Node make one, is read, renamed and
    /// removed through [`literal_path`] and never through the device.
    #[test]
    fn a_device_named_file_is_read_renamed_and_removed_as_a_file() {
        let folder = tempfile::tempdir().expect("temp dir");
        let root = crate::real_paths::real_path(folder.path()).expect("real");
        let con = root.join("con.md");
        let literal = literal_path(&con).into_owned();
        assert_ne!(literal, con);
        std::fs::write(&literal, b"---\nkind: element\n---\n").expect("plants");
        assert_eq!(
            std::fs::read(literal_path(&con)).expect("reads the file"),
            b"---\nkind: element\n---\n"
        );
        let trimmed = root.join("aux.md.");
        std::fs::rename(literal_path(&con), literal_path(&trimmed)).expect("renames");
        assert!(literal_path(&trimmed).exists());
        std::fs::remove_file(literal_path(&trimmed)).expect("removes");
        assert!(!literal_path(&trimmed).exists());
    }
}
