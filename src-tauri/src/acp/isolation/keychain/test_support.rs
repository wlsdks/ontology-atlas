//! What a test build's keychain commands run in place of `security`: the stand-in the test
//! installed, which logs each call and answers from its script, or else a program that finds no
//! item.

use std::cell::RefCell;
use std::path::PathBuf;
use std::process::Command;

use crate::test_folder::TestFolder;

/// Answers every call of a test that installed no stand-in: it prints nothing and fails, as
/// `security` does for an item it cannot find.
const NO_ITEM: &str = "/usr/bin/false";

/// Ends each argument of a call in the log; no argument a test passes holds it.
const SEPARATOR: char = '\u{1f}';

thread_local! {
    /// This test's stand-in; libtest and nextest run each test on a thread of its own.
    static INSTALLED: RefCell<Option<PathBuf>> = const { RefCell::new(None) };
}

/// The test build's keychain command: this thread's stand-in, else one that finds no item.
pub(in crate::acp::isolation) fn keychain_command() -> Command {
    let program = INSTALLED
        .with(|slot| slot.borrow().clone())
        .unwrap_or_else(|| PathBuf::from(NO_ITEM));
    Command::new(program)
}

/// One test's scripted `security`, answering this thread's keychain commands until dropped.
pub(crate) struct KeychainStandIn {
    folder: TestFolder,
}

impl KeychainStandIn {
    /// Each answer is a call's exact arguments and what it prints; that call then succeeds. Any
    /// other call prints nothing and exits 44, `security`'s code for an item it cannot find.
    /// A thread holds one stand-in at a time: a second install while one is live panics, since
    /// dropping the first would clear the slot and send the second's calls to `/usr/bin/false`.
    pub(crate) fn install(answers: &[(&[&str], &str)]) -> Self {
        INSTALLED.with(|slot| {
            assert!(
                slot.borrow().is_none(),
                "a keychain stand-in is already installed on this thread; drop it first"
            );
        });
        let folder = TestFolder::new("keychain-stand-in");
        let log = quoted(&folder.join("calls").to_string_lossy());
        let mut body = format!(
            "printf '%s\\037' \"$@\" >> {log}\nprintf '\\n' >> {log}\n\
             case \"$(printf '%s\\037' \"$@\")\" in\n"
        );
        for (arguments, output) in answers {
            let call: String = arguments
                .iter()
                .map(|argument| format!("{argument}{SEPARATOR}"))
                .collect();
            body += &format!(
                "{}) printf '%s' {}; exit 0;;\n",
                quoted(&call),
                quoted(output)
            );
        }
        body += "esac\nexit 44";
        let program = folder.join("keychain-stand-in");
        crate::test_program::write_stand_in(&program, &body);
        INSTALLED.with(|slot| *slot.borrow_mut() = Some(program));
        Self { folder }
    }

    /// Every call so far, in order, each as its arguments.
    pub(crate) fn calls(&self) -> Vec<Vec<String>> {
        std::fs::read_to_string(self.folder.join("calls"))
            .unwrap_or_default()
            .lines()
            .map(|call| {
                call.trim_end_matches(SEPARATOR)
                    .split(SEPARATOR)
                    .map(str::to_owned)
                    .collect()
            })
            .collect()
    }
}

impl Drop for KeychainStandIn {
    fn drop(&mut self) {
        INSTALLED.with(|slot| *slot.borrow_mut() = None);
    }
}

/// `text` as one shell word, read back unchanged.
fn quoted(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\\''"))
}
