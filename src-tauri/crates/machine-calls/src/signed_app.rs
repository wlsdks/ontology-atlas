//! What an app's signature says it is. A person picks an app by its path, and any program may put
//! another one there; the text of its signature is what tells the two apart.

use std::path::Path;

use crate::macos::code_signature::{
    designated_requirement, is_valid, meets, on_disk, requirement as compiled,
};
use crate::process_key::StartTime;

/// Apple's own programs, its App Store's, and those of a developer Apple gave a Developer ID.
const KNOWN_SIGNER: &str = "anchor apple \
    or anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.9] exists \
    or anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists \
        and certificate leaf[field.1.2.840.113635.100.6.1.13] exists";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignedApp {
    /// The designated requirement, in macOS's own language: true of this app and its later versions, and
    /// of no other. Of an app signed ad hoc it is true of this one version alone.
    pub requirement: String,
    pub has_known_signer: bool,
}

/// `None` without a signature, or with one that is broken. The files beside the program are not read, which
/// takes seconds for a large app.
pub fn signed_app(bundle: &Path) -> Option<SignedApp> {
    let code = on_disk(bundle)?;
    Some(SignedApp {
        requirement: designated_requirement(&code)?,
        has_known_signer: is_valid(&code, Some(&*compiled(KNOWN_SIGNER)?)),
    })
}

/// Whether the process that `started` then still runs with this number and is what `requirement` says.
/// An app that was replaced on the disk while it runs is not, until it starts again.
pub fn is_still(pid: u32, started: StartTime, requirement: &str) -> bool {
    let is_it = || StartTime::of(pid) == Ok(started);
    // The number may pass to another process while macOS reads the signature.
    is_it() && compiled(requirement).is_some_and(|said| meets(pid, &said)) && is_it()
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::process::{Child, Command, Stdio};

    use super::*;

    const SLEEP: &str = "/bin/sleep";

    struct Sleeping(Child);

    impl Sleeping {
        fn of(program: &Path) -> Self {
            Self(Command::new(program).arg("30").spawn().expect("it starts"))
        }

        fn is(&self, requirement: &str) -> bool {
            let started = StartTime::of(self.0.id()).expect("its start");
            is_still(self.0.id(), started, requirement)
        }
    }

    impl Drop for Sleeping {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    fn of(program: &str) -> SignedApp {
        signed_app(Path::new(program)).expect(program)
    }

    /// Signed ad hoc with `name`, as a program without a certificate is.
    fn signed_ad_hoc(program: &Path, name: &str) {
        let mut signs = Command::new("/usr/bin/codesign")
            .args(["--force", "--sign", "-", "--identifier", name])
            .arg(program)
            .stderr(Stdio::null())
            .spawn()
            .expect("codesign");
        assert!(signs.wait().expect("it ends").success());
    }

    #[test]
    fn an_app_of_apple_is_known_by_its_name_and_its_signer() {
        for app in ["/System/Applications/Reminders.app", SLEEP] {
            let app = of(app);
            assert!(app.has_known_signer);
            assert!(app.requirement.contains("anchor apple"), "{app:?}");
        }
        let reminders = of("/System/Applications/Reminders.app").requirement;
        assert!(reminders.contains("com.apple.reminders"), "{reminders}");
    }

    #[test]
    fn a_running_program_is_what_was_picked_and_no_other() {
        let sleeping = Sleeping::of(Path::new(SLEEP));
        assert!(sleeping.is(&of(SLEEP).requirement));
        assert!(!sleeping.is(&of("/bin/cat").requirement));
        for no_requirement in ["", " ", "sleep", "identifier"] {
            assert!(!sleeping.is(no_requirement), "{no_requirement:?}");
        }
        let another = StartTime::of(std::process::id()).expect("this test's start");
        assert!(!is_still(sleeping.0.id(), another, &of(SLEEP).requirement));
    }

    /// The attack: another program is put at the path of the picked one, with the same name. Neither is
    /// started: `syspolicyd` can crash while it checks a new program whose file goes again at once.
    #[test]
    fn a_program_put_in_the_place_of_the_picked_one_is_not_it() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let picked = folder.path().join("app");
        let put_there = |program: &str| {
            let _ = fs::remove_file(&picked);
            fs::copy(program, &picked).expect("copied");
            signed_ad_hoc(&picked, "com.example.app");
            signed_app(&picked).expect("signed").requirement
        };
        let is_there = |requirement: &str| {
            let code = on_disk(&picked).expect("its signature");
            is_valid(&code, Some(&*compiled(requirement).expect("compiled")))
        };
        let first = put_there(SLEEP);
        assert!(is_there(&first));
        let second = put_there("/bin/cat");
        assert!(is_there(&second));
        assert!(!is_there(&first));
    }

    /// This test's own program has no certificate: its linker signed it ad hoc.
    #[test]
    fn a_running_program_without_a_certificate_is_told_from_every_other() {
        let own = std::env::current_exe().expect("this program");
        let own = signed_app(&own).expect("signed");
        assert!(!own.has_known_signer);
        let me = std::process::id();
        let started = StartTime::of(me).expect("its start");
        assert!(is_still(me, started, &own.requirement));

        let folder = tempfile::tempdir().expect("a temporary folder");
        let another = folder.path().join("app");
        fs::copy(SLEEP, &another).expect("copied");
        signed_ad_hoc(&another, "com.example.app");
        let another = signed_app(&another).expect("signed").requirement;
        assert!(!is_still(me, started, &another));
    }

    #[test]
    fn a_program_without_a_whole_signature_is_not_told() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let place = folder.path().join("app");
        assert_eq!(signed_app(&place), None);
        fs::write(&place, "#!/bin/sh\n").expect("written");
        assert_eq!(signed_app(&place), None);
        // This test itself: signed by its linker, and for one kind of processor.
        let own = std::env::current_exe().expect("this program");
        let mut program = fs::read(own).expect("read");
        fs::write(&place, &program).expect("written");
        assert!(signed_app(&place).is_some());
        fs::remove_file(&place).expect("gone");
        let middle = program.len() / 2;
        program[middle] ^= 0xff;
        fs::write(&place, program).expect("written");
        assert_eq!(signed_app(&place), None);
    }
}
