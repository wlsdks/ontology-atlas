use std::ffi::{CStr, OsString};
use std::os::unix::ffi::OsStringExt;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

/// The shell the system gives an account, and the one a Claude Code line runs in when the person's own
/// shell does not read that line.
pub(crate) const SYSTEM_SHELL: &str = if cfg!(target_os = "macos") {
    "/bin/zsh"
} else {
    "/bin/bash"
};

/// The person's account as the system records it, whatever `$SHELL` or `$HOME` say.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Account {
    pub(crate) name: OsString,
    pub(crate) home: PathBuf,
    pub(crate) shell: PathBuf,
}

impl Account {
    pub(crate) fn of_this_person() -> Option<Self> {
        let record = record_of(rustix::process::getuid().as_raw())?;
        Some(Self {
            shell: usable_shell(record.shell),
            ..record
        })
    }
}

fn usable_shell(recorded: PathBuf) -> PathBuf {
    if recorded.is_absolute() && is_program(&recorded) {
        recorded
    } else {
        PathBuf::from(SYSTEM_SHELL)
    }
}

fn is_program(file: &Path) -> bool {
    file.metadata()
        .is_ok_and(|file| file.is_file() && file.permissions().mode() & 0o111 != 0)
}

fn record_of(uid: libc::uid_t) -> Option<Account> {
    const LONGEST_RECORD: usize = 1024 * 1024;
    let mut texts = vec![0; 4 * 1024];
    loop {
        let mut record = std::mem::MaybeUninit::<libc::passwd>::uninit();
        let mut found = std::ptr::null_mut();
        // SAFETY: each pointer is to memory of this function that outlives the call, and the
        // length is that of `texts`.
        let error = unsafe {
            libc::getpwuid_r(
                uid,
                record.as_mut_ptr(),
                texts.as_mut_ptr(),
                texts.len(),
                &raw mut found,
            )
        };
        if error == libc::ERANGE && texts.len() < LONGEST_RECORD {
            texts.resize(texts.len() * 2, 0);
            continue;
        }
        if error != 0 || found.is_null() {
            return None;
        }
        // SAFETY: the call answered 0 and pointed `found` at `record`, so it is filled, and its
        // texts are NUL-terminated in `texts`, which is not changed before they are copied.
        return unsafe {
            let record = record.assume_init();
            Some(Account {
                name: copied(record.pw_name)?,
                home: copied(record.pw_dir)?.into(),
                shell: copied(record.pw_shell)?.into(),
            })
        };
    }
}

/// # Safety
/// `text` is null or points at a NUL-terminated text.
unsafe fn copied(text: *const libc::c_char) -> Option<OsString> {
    // SAFETY: not null here, and NUL-terminated as the caller promises.
    (!text.is_null())
        .then(|| OsString::from_vec(unsafe { CStr::from_ptr(text) }.to_bytes().to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    fn recorded_shell(account: &Account) -> Option<String> {
        let recorded = std::process::Command::new("/usr/bin/dscl")
            .args([".", "-read"])
            .arg(Path::new("/Users").join(&account.name))
            .arg("UserShell")
            .output()
            .unwrap();
        let recorded = String::from_utf8(recorded.stdout).unwrap();
        Some(recorded.trim().strip_prefix("UserShell: ")?.to_string())
    }

    #[cfg(not(target_os = "macos"))]
    fn recorded_shell(account: &Account) -> Option<String> {
        let accounts = std::fs::read_to_string("/etc/passwd").unwrap();
        let name = account.name.to_str()?;
        accounts.lines().find_map(|line| {
            let mut fields = line.split(':');
            (fields.next() == Some(name)).then(|| fields.next_back().unwrap_or_default().into())
        })
    }

    #[test]
    fn the_shell_is_the_account_record_s_and_not_the_variable_s() {
        let account = Account::of_this_person().expect("this person has an account");
        // An account of a directory may have no local record to compare with.
        if let Some(shell) = recorded_shell(&account) {
            assert_eq!(account.shell, usable_shell(shell.into()));
        }
        assert!(account.home.is_absolute());
    }

    #[test]
    fn a_record_without_a_program_for_a_shell_gives_the_system_s() {
        for recorded in ["", "zsh", "/no/such/shell", "/etc/hosts", "/bin"] {
            let shell = usable_shell(recorded.into());
            assert_eq!(shell, Path::new(SYSTEM_SHELL), "{recorded:?}");
        }
        assert_eq!(usable_shell("/bin/bash".into()), Path::new("/bin/bash"));
    }
}
