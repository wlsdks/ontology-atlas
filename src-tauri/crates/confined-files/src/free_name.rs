//! A rename that takes only a name nothing holds. `std::fs::rename` replaces whatever is there, so a
//! check made before it cannot keep a file that another program creates in between.

use std::io;
use std::path::Path;

/// Renames `from` to `to`, or answers `AlreadyExists` and leaves both as they were.
#[cfg(unix)]
pub(crate) fn rename_to_free_name(from: &Path, to: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;

    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    crate::directory_handles::move_new_at(&rustix::fs::CWD, &from, &to)
}

/// Renames `from` to `to`, or answers `AlreadyExists` and leaves both as they were. Windows is given
/// the `\\?\` spelling, as `std::fs::rename` gives it: spelled plainly, a path of 260 characters or
/// more is not found.
#[cfg(windows)]
pub(crate) fn rename_to_free_name(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;

    use windows_sys::Win32::Storage::FileSystem::MoveFileExW;

    let null_ended = |path: &Path| -> Vec<u16> {
        let spelled = crate::verbatim_path(path);
        spelled.as_os_str().encode_wide().chain([0]).collect()
    };
    let (from, to) = (null_ended(from), null_ended(to));
    // SAFETY: both pointers lead to UTF-16 text that ends in a zero and lives through the call. No flag
    // is given, so a name already taken is refused.
    let moved = unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), 0) };
    if moved == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn a_free_name_is_taken_and_a_held_one_is_left_alone() {
        let folder = tempfile::tempdir().unwrap();
        let [new, held, free] = ["new", "held", "free"].map(|name| folder.path().join(name));
        fs::write(&new, "mine").unwrap();
        fs::write(&held, "theirs").unwrap();

        let refused = rename_to_free_name(&new, &held).unwrap_err();
        assert_eq!(refused.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(&held).unwrap(), "theirs");
        assert_eq!(fs::read_to_string(&new).unwrap(), "mine");

        rename_to_free_name(&new, &free).unwrap();
        assert_eq!(fs::read_to_string(&free).unwrap(), "mine");
        assert!(!new.exists());
    }
}
