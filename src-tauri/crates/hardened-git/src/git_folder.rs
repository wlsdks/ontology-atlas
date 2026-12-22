//! How the folder a `git` run is about is spelled on its command line.

use std::borrow::Cow;
use std::path::Path;

/// `folder` as every `git` this crate starts is given it: on Windows a `\\?\C:\…` or
/// `\\?\UNC\server\share\…` folder, which `std::fs::canonicalize` answers with and Git for Windows
/// cannot use, becomes the plain `C:\…` or `\\server\share\…` where that names the same folder:
/// not past `MAX_PATH`, and no part Windows reads as a device or trims (`con`, `notes.`). Elsewhere
/// `folder` itself. [`hardened_git_argv`] and the config pre-reads both call it, so no caller has to.
///
/// [`hardened_git_argv`]: crate::argv::hardened_git_argv
pub(crate) fn git_folder(folder: &Path) -> Cow<'_, Path> {
    #[cfg(windows)]
    {
        if let Some(plain) = plain_share(folder) {
            return Cow::Owned(plain);
        }
    }
    Cow::Borrowed(dunce::simplified(folder))
}

/// `\\?\UNC\server\share\…` as `\\server\share\…`, which `dunce` 1.0 leaves long. Its own test of
/// the parts and the length is asked of the same parts below a drive (`\\?\C:\server\share\…`, one
/// letter longer than the plain share), so a part it keeps long keeps the share long too.
#[cfg(windows)]
fn plain_share(folder: &Path) -> Option<std::path::PathBuf> {
    let rest = folder.to_str()?.strip_prefix(r"\\?\UNC\")?;
    let probe = format!(r"\\?\C:\{rest}");
    let probe = Path::new(&probe);
    (dunce::simplified(probe) != probe).then(|| std::path::PathBuf::from(format!(r"\\{rest}")))
}

#[cfg(all(test, windows))]
mod tests {
    use super::git_folder;
    use std::path::Path;

    #[test]
    fn a_verbatim_folder_reaches_git_plain_and_a_plain_one_unchanged() {
        let given = |path: &str| git_folder(Path::new(path)).into_owned();
        assert_eq!(given(r"\\?\C:\work\repo"), Path::new(r"C:\work\repo"));
        // A mapped drive's share, as `canonicalize` answers for `Z:\repo`.
        assert_eq!(
            given(r"\\?\UNC\server\share\repo"),
            Path::new(r"\\server\share\repo")
        );
        assert_eq!(given(r"C:\work\repo"), Path::new(r"C:\work\repo"));
        assert_eq!(
            given(r"\\server\share\repo"),
            Path::new(r"\\server\share\repo")
        );
        // `con` names the console without the prefix, so the long spelling stays.
        assert_eq!(given(r"\\?\C:\con"), Path::new(r"\\?\C:\con"));
        assert_eq!(
            given(r"\\?\UNC\server\share\con"),
            Path::new(r"\\?\UNC\server\share\con")
        );
    }
}
