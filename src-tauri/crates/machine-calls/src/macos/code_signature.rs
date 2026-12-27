//! Who signed a running program: the Security framework's checks, asked by the audit token the kernel
//! gives, never by a process id or a path.

use std::path::Path;
use std::ptr::NonNull;

use objc2_core_foundation::{
    CFArray, CFData, CFDictionary, CFNumber, CFRetained, CFString, CFType, CFURL, ConcreteType,
    Type,
};
use objc2_security::{
    SecCSFlags, SecCertificate, SecCode, SecCodeStatus, SecRequirement, SecStaticCode,
    errSecSuccess, kSecCSDoNotValidateResources, kSecCSDynamicInformation,
    kSecCSSigningInformation, kSecCodeInfoCertificates, kSecCodeInfoIdentifier, kSecCodeInfoStatus,
    kSecGuestAttributeAudit, kSecGuestAttributePid,
};

use crate::macos::peer_token::AuditToken;

/// `CS_RUNTIME` in `<kern/cs_blobs.h>`: the hardened runtime is on, so no library is inserted.
const HARDENED: u32 = 0x1_0000;
/// `CS_GET_TASK_ALLOW`: another program may take over its memory.
const LETS_OTHERS_IN: u32 = 0x4;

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
    signature(&*running(who.as_opaque())?)
}

/// Whether macOS finds the program with this number unbroken and `requirement` true of it. The number
/// alone names nothing for long: the caller sees to that.
pub(crate) fn meets(pid: u32, requirement: &SecRequirement) -> bool {
    let Ok(pid) = i32::try_from(pid) else {
        return false;
    };
    // SAFETY: a constant of the framework, live for as long as the program.
    let number = unsafe { kSecGuestAttributePid };
    let who =
        CFDictionary::<CFString, CFNumber>::from_slices(&[number], &[&*CFNumber::new_i32(pid)]);
    running(who.as_opaque()).is_some_and(|code| {
        // SAFETY: both objects are live.
        let valid = unsafe { code.check_validity(SecCSFlags::NoNetworkAccess, Some(requirement)) };
        valid == errSecSuccess
    })
}

/// `who` holds one attribute with the type macOS asks for.
fn running(who: &CFDictionary) -> Option<CFRetained<SecCode>> {
    // SAFETY: the dictionary is live and as this function asks for; the call fills `code` with an object
    // the caller owns.
    created(|code| unsafe {
        SecCode::copy_guest_with_attributes(None, Some(who), SecCSFlags::DefaultFlags, code)
    })
}

/// The program or bundle at `path`, if its signature is unbroken as far as it can be told without reading
/// every file beside the program.
pub(crate) fn on_disk(path: &Path) -> Option<CFRetained<SecStaticCode>> {
    let place = CFURL::from_file_path(path)?;
    let code = created(|code| {
        // SAFETY: the place is live, and the call fills `code` with an object the caller owns.
        unsafe { SecStaticCode::create_with_path(&place, SecCSFlags::DefaultFlags, code.cast()) }
    })?;
    is_valid(&code, None).then_some(code)
}

pub(crate) fn is_valid(code: &SecStaticCode, requirement: Option<&SecRequirement>) -> bool {
    let flags = SecCSFlags::from_bits_retain(kSecCSDoNotValidateResources);
    // SAFETY: both objects are live.
    unsafe {
        code.check_validity(flags | SecCSFlags::NoNetworkAccess, requirement) == errSecSuccess
    }
}

/// What macOS itself goes by to call a later version the same program.
pub(crate) fn designated_requirement(code: &SecStaticCode) -> Option<String> {
    let requirement: CFRetained<SecRequirement> = created(|made| {
        // SAFETY: the code is live, and the call fills `made` with an object the caller owns.
        unsafe { SecCode::copy_designated_requirement(code, SecCSFlags::DefaultFlags, made) }
    })?;
    let text: CFRetained<CFString> = created(|text| {
        // SAFETY: the requirement is live, and the call fills `text` with a text the caller owns.
        unsafe { requirement.copy_string(SecCSFlags::DefaultFlags, text.cast()) }
    })?;
    Some(text.to_string())
}

pub(crate) fn requirement(text: &str) -> Option<CFRetained<SecRequirement>> {
    let text = CFString::from_str(text);
    created(|made| {
        // SAFETY: the text is live, and the call fills `made` with an object the caller owns.
        unsafe { SecRequirement::create_with_string(&text, SecCSFlags::DefaultFlags, made) }
    })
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
