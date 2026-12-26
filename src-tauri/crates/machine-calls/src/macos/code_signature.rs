//! Who signed a running program, and which program holds the other end of a Unix socket: the Security
//! framework's checks, asked by the audit token the kernel gives, never by a process id or a path.

use std::os::fd::{AsRawFd as _, BorrowedFd};
use std::ptr::NonNull;

use objc2_core_foundation::{
    CFArray, CFData, CFDictionary, CFNumber, CFRetained, CFString, CFType, ConcreteType, Type,
};
use objc2_security::{
    SecCSFlags, SecCertificate, SecCode, SecCodeStatus, SecStaticCode, errSecSuccess,
    kSecCSDynamicInformation, kSecCSSigningInformation, kSecCodeInfoCertificates,
    kSecCodeInfoIdentifier, kSecCodeInfoStatus, kSecGuestAttributeAudit,
};

/// `CS_RUNTIME` in `<kern/cs_blobs.h>`: the hardened runtime is on, so no library is inserted.
const HARDENED: u32 = 0x1_0000;
/// `CS_GET_TASK_ALLOW`: another program may take over its memory.
const LETS_OTHERS_IN: u32 = 0x4;

/// `audit_token_t`: a process, its user, and a number that changes when it becomes another program.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct AuditToken([u32; 8]);

impl AuditToken {
    /// `audit_token_to_pid`.
    pub(crate) const fn pid(self) -> u32 {
        self.0[5]
    }

    fn bytes(self) -> Vec<u8> {
        self.0.into_iter().flat_map(u32::to_ne_bytes).collect()
    }
}

/// The process that used the other end of `socket` last. `None` once that process is gone.
pub(crate) fn peer_token(socket: BorrowedFd<'_>) -> Option<AuditToken> {
    let mut token = [0_u32; 8];
    let whole = libc::socklen_t::try_from(size_of_val(&token)).ok()?;
    let mut size = whole;
    // SAFETY: the buffer is one `audit_token_t`, eight plain integers, and the call is told its size.
    let status = unsafe {
        libc::getsockopt(
            socket.as_raw_fd(),
            libc::SOL_LOCAL,
            libc::LOCAL_PEERTOKEN,
            token.as_mut_ptr().cast(),
            &raw mut size,
        )
    };
    (status == 0 && size == whole).then_some(AuditToken(token))
}

/// What a running program's signature says, after macOS found it unbroken.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CodeSignature {
    pub(crate) identifier: String,
    /// The signing certificate itself. An ad hoc signature has none.
    pub(crate) certificate: Option<Vec<u8>>,
    pub(crate) is_closed_to_others: bool,
}

pub(crate) fn own_signature() -> Option<CodeSignature> {
    // SAFETY: the call fills `code` with an object the caller owns.
    let code = created(|code| unsafe { SecCode::copy_self(SecCSFlags::DefaultFlags, code) })?;
    signature(&code)
}

pub(crate) fn signature_of(token: AuditToken) -> Option<CodeSignature> {
    let token = CFData::from_bytes(&token.bytes());
    // SAFETY: a constant of the framework, live for as long as the program.
    let audit = unsafe { kSecGuestAttributeAudit };
    let who = CFDictionary::<CFString, CFData>::from_slices(&[audit], &[&*token]);
    // SAFETY: `who` holds the one attribute with the type macOS asks for; the call fills `code` with an
    // object the caller owns.
    let code = created(|code| unsafe {
        SecCode::copy_guest_with_attributes(
            None,
            Some(who.as_opaque()),
            SecCSFlags::DefaultFlags,
            code,
        )
    })?;
    signature(&code)
}

fn signature(code: &SecCode) -> Option<CodeSignature> {
    // SAFETY: the object is live; no requirement is passed.
    let valid = unsafe { code.check_validity(SecCSFlags::NoNetworkAccess, None) };
    if valid != errSecSuccess {
        return None;
    }
    // SAFETY: `SecCode.h` allows a `SecCodeRef` wherever a `SecStaticCodeRef` is asked for, and only
    // so does it answer for the running program. Both are opaque.
    let running: &SecStaticCode = unsafe { NonNull::from(code).cast().as_ref() };
    let asked = SecCSFlags::from_bits_retain(kSecCSSigningInformation | kSecCSDynamicInformation);
    let told: CFRetained<CFDictionary> = created(|told| {
        // SAFETY: the object is live, and the call fills `told` with a dictionary the caller owns.
        unsafe { SecCode::copy_signing_information(running, asked, told.cast()) }
    })?;
    // SAFETY: the keys of this answer are strings and its values are objects.
    let told: CFRetained<CFDictionary<CFString, CFType>> =
        unsafe { CFRetained::cast_unchecked(told) };
    // SAFETY: constants of the framework, live for as long as the program.
    let (identifier, status, certificates) = unsafe {
        (
            kSecCodeInfoIdentifier,
            kSecCodeInfoStatus,
            kSecCodeInfoCertificates,
        )
    };
    let status = entry::<CFNumber>(&told, status)?.as_i64()?;
    let status = u32::try_from(status).ok()?;
    let open = LETS_OTHERS_IN | SecCodeStatus::Debugged.bits();
    Some(CodeSignature {
        identifier: entry::<CFString>(&told, identifier)?.to_string(),
        certificate: entry::<CFArray>(&told, certificates).and_then(|chain| first(&chain)),
        is_closed_to_others: status & HARDENED != 0 && status & open == 0,
    })
}

/// The first of a chain is the one that signed.
fn first(chain: &CFRetained<CFArray>) -> Option<Vec<u8>> {
    // SAFETY: an array of this answer holds objects only.
    let chain: CFRetained<CFArray<CFType>> = unsafe { CFRetained::cast_unchecked(chain.clone()) };
    let signer = chain.get(0)?.downcast::<SecCertificate>().ok()?;
    // SAFETY: the certificate is live.
    Some(unsafe { signer.data() }.to_vec())
}

fn entry<T: ConcreteType>(
    told: &CFDictionary<CFString, CFType>,
    key: &CFString,
) -> Option<CFRetained<T>> {
    told.get(key)?.downcast().ok()
}

/// What a call that follows Core Foundation's rule of the word `Copy` leaves in the place it is given.
fn created<T: Type>(call: impl FnOnce(NonNull<*mut T>) -> i32) -> Option<CFRetained<T>> {
    let mut made: *mut T = std::ptr::null_mut();
    let status = call(NonNull::from(&mut made));
    let made = NonNull::new(made).filter(|_| status == errSecSuccess)?;
    // SAFETY: the call succeeded, and what it copied is the caller's to release.
    Some(unsafe { CFRetained::from_raw(made) })
}
