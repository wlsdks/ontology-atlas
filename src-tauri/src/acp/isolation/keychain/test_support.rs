//! What a test build's keychain commands run in place of `security`: the stand-in the test
//! installed, which logs each call and answers from its script, or else a program that finds no
//! item.

use std::cell::RefCell;
use std::path::PathBuf;
use std::process::Command;

use super::{DELETE_ITEM, FIND_ITEM};
use crate::test_folder::TestFolder;

/// Answers every call of a test that installed no stand-in: it prints nothing and exits 44, as
/// `security` does for an item it cannot find.
const NO_ITEM: &str = "exit 44";

/// Ends each argument of a call in the log; no argument a test passes holds it.
const SEPARATOR: char = '\u{1f}';

thread_local! {
    /// This test's stand-in; libtest and nextest run each test on a thread of its own.
    static INSTALLED: RefCell<Option<PathBuf>> = const { RefCell::new(None) };
}

/// The test build's keychain command: this thread's stand-in, else one that finds no item.
pub(in crate::acp::isolation) fn keychain_command() -> Command {
    if let Some(program) = INSTALLED.with(|slot| slot.borrow().clone()) {
        return Command::new(program);
    }
    let mut no_item = Command::new("/bin/sh");
    crate::child_process::no_console::hide_console(&mut no_item).args(["-c", NO_ITEM]);
    no_item
}

/// What a deletion does to a stand-in that holds items.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Deletion {
    /// Takes one item away.
    Works,
    /// Works once the person has typed the password.
    WorksAfterAPassword,
    /// Says it worked, and the item is still there.
    LiesThatItWorked,
    Fails,
    NeverEnds,
}

/// One test's scripted `security`, answering this thread's keychain commands until dropped.
pub(crate) struct KeychainStandIn {
    folder: TestFolder,
}

impl KeychainStandIn {
    /// Each answer is a call's exact arguments and what it prints; that call then succeeds. Any
    /// other call prints nothing and exits 44, `security`'s code for an item it cannot find.
    /// A thread holds one stand-in at a time: a second install while one is live panics, since
    /// dropping the first would clear the slot and leave the second's calls unanswered.
    pub(crate) fn install(answers: &[(&[&str], &str)]) -> Self {
        Self::install_script(|_| {
            let mut cases = String::from("case \"$(printf '%s\\037' \"$@\")\" in\n");
            for (arguments, output) in answers {
                let call: String = arguments
                    .iter()
                    .map(|argument| format!("{argument}{SEPARATOR}"))
                    .collect();
                cases += &format!(
                    "{}) printf '%s' {}; exit 0;;\n",
                    quoted(&call),
                    quoted(output)
                );
            }
            cases + "esac"
        })
    }

    /// A keychain that holds `items` items of `service`, one per account: a lookup prints the
    /// attributes of one while any is left.
    pub(crate) fn holding(service: &str, items: usize, deletion: Deletion) -> Self {
        Self::install_script(|folder| {
            let held = folder.join("held");
            std::fs::create_dir(&held).expect("the stand-in's items");
            for item in 0..items {
                std::fs::write(held.join(item.to_string()), b"").expect("an item");
            }
            let held = quoted(&held.to_string_lossy());
            let delete = match deletion {
                Deletion::Works => format!("rm {held}/\"$(ls {held} | head -1)\"; exit 0"),
                Deletion::WorksAfterAPassword => {
                    format!("sleep 4; rm {held}/\"$(ls {held} | head -1)\"; exit 0")
                }
                Deletion::LiesThatItWorked => "exit 0".to_owned(),
                Deletion::Fails => "exit 36".to_owned(),
                Deletion::NeverEnds => "exec /bin/sleep 60".to_owned(),
            };
            let service = quoted(service);
            format!(
                "if [ \"$3\" = {service} ] && [ -n \"$(ls {held})\" ]; then\n\
                 case \"$1\" in\n\
                 {FIND_ITEM}) printf '    \"svce\"<blob>=\"%s\"\\n' {service}; exit 0;;\n\
                 {DELETE_ITEM}) {delete};;\n\
                 esac\nfi"
            )
        })
    }

    /// A keychain that answers nothing about any item, as a locked one does.
    pub(crate) fn locked() -> Self {
        Self::install_script(|_| "exit 36".to_owned())
    }

    fn install_script(answers: impl FnOnce(&std::path::Path) -> String) -> Self {
        INSTALLED.with(|slot| {
            assert!(
                slot.borrow().is_none(),
                "a keychain stand-in is already installed on this thread; drop it first"
            );
        });
        let folder = TestFolder::new("keychain-stand-in");
        let log = quoted(&folder.join("calls").to_string_lossy());
        let body = format!(
            "printf '%s\\037' \"$@\" >> {log}\nprintf '\\n' >> {log}\n{}\nexit 44",
            answers(&folder)
        );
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
