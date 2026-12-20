//! The person's home folder, read in one place.

use std::path::PathBuf;

/// The home folder as a terminal the person opens finds it: `USERPROFILE` on Windows, `HOME`
/// elsewhere, when set and not empty. Without it the account's record from the operating system
/// (`dirs::home_dir`), so a launch with neither variable, as a Windows app has no `HOME`, still has
/// one. None only when neither names a folder.
pub(crate) fn home_folder() -> Option<PathBuf> {
    home_from(
        std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }),
        dirs::home_dir,
    )
}

fn home_from(
    variable: Option<std::ffi::OsString>,
    recorded: impl FnOnce() -> Option<PathBuf>,
) -> Option<PathBuf> {
    variable
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(recorded)
        .filter(|home| !home.as_os_str().is_empty())
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;
    use std::path::PathBuf;

    use super::home_from;

    #[test]
    fn the_variable_wins_and_an_unset_or_empty_one_falls_back_to_the_record() {
        let recorded = || Some(PathBuf::from("/Users/recorded"));
        assert_eq!(
            home_from(Some(OsString::from("/Users/me")), recorded),
            Some(PathBuf::from("/Users/me"))
        );
        assert_eq!(
            home_from(None, recorded),
            Some(PathBuf::from("/Users/recorded"))
        );
        assert_eq!(
            home_from(Some(OsString::new()), recorded),
            Some(PathBuf::from("/Users/recorded"))
        );
        assert_eq!(home_from(None, || None), None);
        assert_eq!(
            home_from(Some(OsString::new()), || Some(PathBuf::new())),
            None
        );
    }
}
