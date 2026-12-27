use std::ffi::{OsStr, OsString};
use std::io;
use std::os::windows::ffi::OsStringExt as _;
use std::os::windows::io::{AsRawHandle as _, FromRawHandle as _, OwnedHandle};
use std::path::{Path, PathBuf};
use std::ptr;

use windows_sys::Win32::Foundation::HANDLE;
use windows_sys::Win32::Security::{TOKEN_DUPLICATE, TOKEN_QUERY};
use windows_sys::Win32::System::Environment::{CreateEnvironmentBlock, DestroyEnvironmentBlock};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

/// The person's account as the system records it, whatever Atlas itself was started with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Account {
    pub(crate) name: OsString,
    pub(crate) home: PathBuf,
    pub(crate) shell: PathBuf,
}

impl Account {
    pub(crate) fn of_this_person() -> Option<Self> {
        let login = variables_of_the_login().ok()?;
        Some(Self {
            name: value_of(&login, "USERNAME")?.to_owned(),
            home: value_of(&login, "USERPROFILE")?.into(),
            shell: shell(&login)?,
        })
    }
}

pub(crate) fn value_of<'a>(variables: &'a [(OsString, OsString)], name: &str) -> Option<&'a OsStr> {
    let mut found = variables
        .iter()
        .filter(|(one, _)| one.eq_ignore_ascii_case(name));
    found.next().map(|(_, value)| value.as_os_str())
}

/// The PowerShell the person installed, or else the one of the system.
fn shell(login: &[(OsString, OsString)]) -> Option<PathBuf> {
    let installed = value_of(login, "ProgramFiles")
        .map(|programs| Path::new(programs).join(r"PowerShell\7\pwsh.exe"));
    let system = Path::new(value_of(login, "SystemRoot")?);
    installed
        .filter(|shell| shell.is_file())
        .or_else(|| Some(system.join(r"System32\WindowsPowerShell\v1.0\powershell.exe")))
}

/// What a program has that the person starts from their desktop: nothing of Atlas's own.
pub(crate) fn variables_of_the_login() -> io::Result<Vec<(OsString, OsString)>> {
    let mut token: HANDLE = ptr::null_mut();
    let rights = TOKEN_QUERY | TOKEN_DUPLICATE;
    // SAFETY: the pseudo-handle of this process needs no closing, and `token` is a live out pointer.
    if unsafe { OpenProcessToken(GetCurrentProcess(), rights, &raw mut token) } == 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the call succeeded, so `token` is an open handle that nothing else owns.
    let token = unsafe { OwnedHandle::from_raw_handle(token) };
    let mut block = ptr::null_mut();
    // SAFETY: the token is open for the call, and `block` is a live out pointer.
    if unsafe { CreateEnvironmentBlock(&raw mut block, token.as_raw_handle(), 0) } == 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the call filled `block` with texts that each end with a zero, and one more zero at the end.
    let variables = unsafe { read(block.cast_const().cast()) };
    // SAFETY: the block is that of the call above, and nothing points into it any more.
    unsafe { DestroyEnvironmentBlock(block) };
    Ok(variables)
}

/// # Safety
/// `block` points at texts that each end with a zero, with one more zero behind the last.
unsafe fn read(mut block: *const u16) -> Vec<(OsString, OsString)> {
    let mut variables = Vec::new();
    loop {
        // SAFETY: a text begins here, or the last zero stands here, as the caller promises.
        let text = unsafe {
            let mut length = 0;
            while *block.add(length) != 0 {
                length += 1;
            }
            std::slice::from_raw_parts(block, length)
        };
        if text.is_empty() {
            return variables;
        }
        // One of a drive's folder is named `=C:`, so the first letter belongs to every name.
        let mark = text
            .iter()
            .skip(1)
            .position(|letter| *letter == u16::from(b'='));
        if let Some((name, value)) = mark.and_then(|at| text.split_at_checked(at + 1)) {
            let value = value.get(1..).unwrap_or_default();
            variables.push((OsString::from_wide(name), OsString::from_wide(value)));
        }
        // SAFETY: the text ends with a zero inside the block, and at least one more stands behind that.
        block = unsafe { block.add(text.len() + 1) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_account_is_that_of_the_login_with_a_shell_that_is_there() {
        let account = Account::of_this_person().expect("this person has an account");
        assert!(account.home.is_dir());
        assert!(account.shell.is_file(), "{account:?}");
        let ours = std::env::var_os("USERNAME").expect("a name");
        assert_eq!(account.name, ours);
    }
}
