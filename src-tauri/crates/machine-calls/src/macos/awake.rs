//! Asks macOS not to sleep for lack of use. The display may still turn off, and a closed lid, the Apple
//! menu and an empty battery still put the Mac to sleep. No setting of the person is changed.

use std::ffi::{CStr, c_char, c_void};
use std::time::Duration;

type CFStringRef = *const c_void;
type AssertionId = u32;

/// `kCFStringEncodingUTF8`.
const UTF8: u32 = 0x0800_0100;
/// `kIOReturnSuccess`.
const TAKEN: i32 = 0;
/// `kIOPSTimeRemainingUnlimited`: the Mac is not on its battery.
const UNLIMITED: f64 = -2.0;
/// `kIOPMAssertPreventUserIdleSystemSleep`.
const NO_IDLE_SLEEP: &CStr = c"PreventUserIdleSystemSleep";
/// `kIOPMAssertionTimeoutActionRelease`.
const LETS_GO: &CStr = c"TimeoutActionRelease";

#[link(name = "IOKit", kind = "framework")]
unsafe extern "C" {
    fn IOPMAssertionCreateWithDescription(
        kind: CFStringRef,
        name: CFStringRef,
        details: CFStringRef,
        readable_reason: CFStringRef,
        bundle_path: CFStringRef,
        timeout_seconds: f64,
        timeout_action: CFStringRef,
        id: *mut AssertionId,
    ) -> i32;
    fn IOPMAssertionRelease(id: AssertionId) -> i32;
    fn IOPSGetTimeRemainingEstimate() -> f64;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFStringCreateWithCString(
        allocator: *const c_void,
        text: *const c_char,
        encoding: u32,
    ) -> CFStringRef;
    fn CFRelease(value: *const c_void);
}

struct Text(CFStringRef);

impl Text {
    fn new(text: &CStr) -> Option<Self> {
        // SAFETY: a NUL-terminated UTF-8 string; the default allocator.
        let made = unsafe { CFStringCreateWithCString(std::ptr::null(), text.as_ptr(), UTF8) };
        (!made.is_null()).then_some(Self(made))
    }
}

impl Drop for Text {
    fn drop(&mut self) {
        // SAFETY: made by a Create call and released once, here.
        unsafe { CFRelease(self.0) };
    }
}

/// Keeps the Mac awake until it is dropped, its time is over or this program ends, whichever is first.
#[derive(Debug)]
pub struct Awake(AssertionId);

impl Awake {
    /// `name` is what `pmset -g assertions` shows. `None` where macOS did not take it.
    pub fn for_at_most(time: Duration, name: &CStr) -> Option<Self> {
        let (kind, name, action) = (
            Text::new(NO_IDLE_SLEEP)?,
            Text::new(name)?,
            Text::new(LETS_GO)?,
        );
        let none = std::ptr::null();
        let mut id = 0;
        // SAFETY: three live strings, no others, and room for the id.
        let answer = unsafe {
            IOPMAssertionCreateWithDescription(
                kind.0,
                name.0,
                none,
                none,
                none,
                time.as_secs_f64(),
                action.0,
                &raw mut id,
            )
        };
        (answer == TAKEN).then_some(Self(id))
    }
}

impl Drop for Awake {
    fn drop(&mut self) {
        // SAFETY: an id macOS gave; of one whose time is over it only says that there is none.
        unsafe { IOPMAssertionRelease(self.0) };
    }
}

/// Whether the Mac runs on no battery now.
pub fn is_on_power() -> bool {
    // SAFETY: it takes nothing and answers a number.
    let remaining = unsafe { IOPSGetTimeRemainingEstimate() };
    (remaining - UNLIMITED).abs() < f64::EPSILON
}

#[cfg(test)]
mod tests {
    use std::process::Command;

    use super::*;

    #[expect(
        clippy::disallowed_methods,
        reason = "pmset only prints, and a test that hangs is ended"
    )]
    fn is_listed(name: &str) -> bool {
        let mut asked = Command::new("/usr/bin/pmset");
        let listed = asked.args(["-g", "assertions"]).output();
        let listed = String::from_utf8(listed.expect("pmset ran").stdout).expect("text");
        let own = format!("pid {}(", std::process::id());
        let mut lines = listed.lines();
        lines.any(|line| {
            line.contains(&own)
                && line.contains("PreventUserIdleSystemSleep")
                && line.contains(name)
        })
    }

    #[test]
    fn macos_lists_the_hold_until_it_is_dropped() {
        let name = "Ontology Atlas test of one hold";
        let held = Awake::for_at_most(Duration::from_mins(1), c"Ontology Atlas test of one hold")
            .expect("macOS took it");
        assert!(is_listed(name));
        drop(held);
        assert!(!is_listed(name));
    }

    #[test]
    fn a_hold_nobody_drops_ends_with_its_time() {
        let name = "Ontology Atlas test of a short hold";
        let held = Awake::for_at_most(
            Duration::from_secs(1),
            c"Ontology Atlas test of a short hold",
        )
        .expect("macOS took it");
        assert!(is_listed(name));
        std::thread::sleep(Duration::from_secs(3));
        assert!(!is_listed(name));
        drop(held);
    }
}
