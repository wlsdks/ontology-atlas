#![expect(
    unsafe_code,
    reason = "no safe wrapper linked here names an account or makes a descriptor"
)]

use std::fs::File;
use std::io;
use std::os::windows::ffi::OsStrExt as _;
use std::os::windows::io::{AsRawHandle as _, FromRawHandle as _, OwnedHandle};
use std::path::Path;
use std::ptr;

use windows_sys::Win32::Foundation::{ERROR_SUCCESS, HANDLE, LocalFree};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, GetSecurityInfo,
    SDDL_REVISION_1, SE_KERNEL_OBJECT,
};
use windows_sys::Win32::Security::{
    EqualSid, GetTokenInformation, OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, PSID,
    SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER, TokenUser,
};
use windows_sys::Win32::Storage::FileSystem::CreateDirectoryW;
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

/// Memory that a call of the system gave and wants back by `LocalFree`.
struct OfTheSystem(*mut core::ffi::c_void);

impl Drop for OfTheSystem {
    fn drop(&mut self) {
        // SAFETY: each call that fills one hands over memory of `LocalAlloc`, which nothing else frees.
        unsafe { LocalFree(self.0) };
    }
}

/// The account this program runs as.
struct Account {
    /// A `TOKEN_USER` with the id behind it, in words so that it is aligned.
    record: Vec<u64>,
}

impl Account {
    fn of_this_program() -> io::Result<Self> {
        let mut token: HANDLE = ptr::null_mut();
        // SAFETY: the pseudo-handle of this process needs no closing, and `token` is a live out pointer.
        if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &raw mut token) } == 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: the call succeeded, so `token` is an open handle that nothing else owns.
        let token = unsafe { OwnedHandle::from_raw_handle(token) };
        let mut length = 0;
        // SAFETY: with no room the call only tells how much it needs.
        unsafe {
            GetTokenInformation(
                token.as_raw_handle(),
                TokenUser,
                ptr::null_mut(),
                0,
                &raw mut length,
            );
        }
        let mut record = vec![0_u64; (length as usize).div_ceil(size_of::<u64>())];
        // SAFETY: `record` has room for `length` bytes, and is aligned for a `TOKEN_USER`.
        let read = unsafe {
            GetTokenInformation(
                token.as_raw_handle(),
                TokenUser,
                record.as_mut_ptr().cast(),
                length,
                &raw mut length,
            )
        };
        if read == 0 || record.len() * size_of::<u64>() < size_of::<TOKEN_USER>() {
            return Err(io::Error::last_os_error());
        }
        Ok(Self { record })
    }

    /// Points into `record`.
    fn id(&self) -> PSID {
        // SAFETY: the system wrote a whole `TOKEN_USER` at the start of `record`, which is aligned for it.
        unsafe { (*self.record.as_ptr().cast::<TOKEN_USER>()).User.Sid }
    }

    fn name(&self) -> io::Result<String> {
        let mut name = ptr::null_mut();
        // SAFETY: the id lives as long as `self`, and `name` is a live out pointer.
        if unsafe { ConvertSidToStringSidW(self.id(), &raw mut name) } == 0 {
            return Err(io::Error::last_os_error());
        }
        let freed = OfTheSystem(name.cast());
        // SAFETY: the call gave a text that ends with a zero, and it is copied before it is freed.
        let copied = unsafe {
            let mut length = 0;
            while *name.add(length) != 0 {
                length += 1;
            }
            String::from_utf16_lossy(std::slice::from_raw_parts(name, length))
        };
        drop(freed);
        Ok(copied)
    }
}

/// Who may open a thing, for the call that makes it.
pub(super) struct ForThisAccount {
    descriptor: OfTheSystem,
}

impl ForThisAccount {
    /// `rights` as the words of a descriptor say them: which are passed on to what is made below, and what is
    /// let. The owner is named, or an elevated program would leave the thing to all administrators.
    pub(super) fn with(rights: &str) -> io::Result<Self> {
        let account = Account::of_this_program()?.name()?;
        let words = format!("O:{account}D:P(A;{rights};;;{account})");
        let words: Vec<u16> = words.encode_utf16().chain([0]).collect();
        let mut descriptor: PSECURITY_DESCRIPTOR = ptr::null_mut();
        // SAFETY: `words` ends with a zero, `descriptor` is a live out pointer, and the length may be null.
        let made = unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                words.as_ptr(),
                SDDL_REVISION_1,
                &raw mut descriptor,
                ptr::null_mut(),
            )
        };
        if made == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Self {
            descriptor: OfTheSystem(descriptor),
        })
    }

    /// No program that is started inherits the thing. The descriptor is that of `self`.
    pub(super) fn attributes(&self) -> SECURITY_ATTRIBUTES {
        SECURITY_ATTRIBUTES {
            nLength: u32::try_from(size_of::<SECURITY_ATTRIBUTES>()).unwrap_or(u32::MAX),
            lpSecurityDescriptor: self.descriptor.0,
            bInheritHandle: 0,
        }
    }
}

// SAFETY: the descriptor is only read once it is made, and freed by whoever drops it last.
unsafe impl Send for ForThisAccount {}

/// Makes `folder`, which was not there, for this account alone, with all that will be made in it.
pub fn make_own_folder(folder: &Path) -> io::Result<()> {
    let name: Vec<u16> = folder.as_os_str().encode_wide().chain([0]).collect();
    let account = ForThisAccount::with("OICI;FA")?;
    let attributes = account.attributes();
    // SAFETY: `name` ends with a zero, and the descriptor lives until `account` drops, after the call.
    if unsafe { CreateDirectoryW(name.as_ptr(), &raw const attributes) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

/// Whether the other end of `pipe` was made by this account.
pub(super) fn is_own(pipe: &File) -> io::Result<bool> {
    let mut owner: PSID = ptr::null_mut();
    let mut descriptor: PSECURITY_DESCRIPTOR = ptr::null_mut();
    // SAFETY: the handle is open for the call, and both out pointers live. `owner` points into the descriptor.
    let told = unsafe {
        GetSecurityInfo(
            pipe.as_raw_handle(),
            SE_KERNEL_OBJECT,
            OWNER_SECURITY_INFORMATION,
            &raw mut owner,
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            &raw mut descriptor,
        )
    };
    if told != ERROR_SUCCESS {
        return Err(io::Error::from_raw_os_error(told.cast_signed()));
    }
    let _descriptor = OfTheSystem(descriptor);
    let account = Account::of_this_program()?;
    // SAFETY: both ids are whole and live here: one in the descriptor, one in `account`.
    Ok(!owner.is_null() && unsafe { EqualSid(owner, account.id()) } != 0)
}
