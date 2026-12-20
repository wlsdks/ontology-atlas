//! How the folder a `git` run is about is spelled on its command line.

use std::path::Path;

/// `folder` as every `git` this crate starts is given it: on Windows a `\\?\C:\…` folder, which
/// `std::fs::canonicalize` answers with and Git for Windows cannot use, becomes the plain `C:\…`
/// where that names the same folder (`dunce::simplified`: not past `MAX_PATH`, no part Windows
/// reads as a device or trims). Elsewhere `folder` itself. [`hardened_git_argv`] and the config
/// pre-reads both call it, so no caller has to.
///
/// [`hardened_git_argv`]: crate::hardened_git_argv
pub(crate) fn git_folder(folder: &Path) -> &Path {
    dunce::simplified(folder)
}

#[cfg(all(test, windows))]
mod tests {
    use super::git_folder;
    use std::path::Path;

    #[test]
    fn a_verbatim_folder_reaches_git_plain_and_a_plain_one_unchanged() {
        assert_eq!(
            git_folder(Path::new(r"\\?\C:\work\repo")),
            Path::new(r"C:\work\repo")
        );
        assert_eq!(
            git_folder(Path::new(r"\\?\UNC\server\share\repo")),
            Path::new(r"\\server\share\repo")
        );
        assert_eq!(
            git_folder(Path::new(r"C:\work\repo")),
            Path::new(r"C:\work\repo")
        );
        // `con` names the console without the prefix, so the long spelling stays.
        assert_eq!(
            git_folder(Path::new(r"\\?\C:\con")),
            Path::new(r"\\?\C:\con")
        );
    }
}
