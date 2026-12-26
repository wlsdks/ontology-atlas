//! Whether a Git is the watcher that Git itself keeps on the files of a repository (`fsmonitor--daemon`). An
//! agent program may start one and keep it as long as its session lives, and nobody waits for it. As of a
//! script's name, the block of arguments is erased before the answer leaves this file.

// Only macOS hands over a program's arguments.
#[cfg(all(test, target_os = "macos"))]
#[expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test starts a real watcher and ends it, and the test runner ends one that hangs"
)]
mod tests;

use crate::script_name::{BLOCK_BYTES, Erased, as_text, file_name, program_and_arguments};

const WATCHER: &str = "fsmonitor--daemon";
/// Options of Git itself that take the next word unless a `=` holds their value.
const WITH_VALUE: [&str; 8] = [
    "-C",
    "-c",
    "--attr-source",
    "--config-env",
    "--git-dir",
    "--namespace",
    "--super-prefix",
    "--work-tree",
];

/// `read` answers how many bytes of the block it wrote.
pub fn is_git_watcher(read: &mut dyn FnMut(&mut [u8]) -> Option<usize>) -> bool {
    let mut block = vec![0; BLOCK_BYTES];
    let block = Erased(&mut block);
    let written = read(block.0).and_then(|written| block.0.get(..written));
    written.is_some_and(|written| command_of_git(written) == Some(WATCHER))
}

/// The first word that is no option of Git and no option's value.
fn command_of_git(block: &[u8]) -> Option<&str> {
    let (program, mut words) = program_and_arguments(block)?;
    if file_name(as_text(program)?) != "git" {
        return None;
    }
    words.next()?;
    loop {
        let word = as_text(words.next()?)?;
        if WITH_VALUE.contains(&word) {
            words.next()?;
        } else if !word.starts_with('-') {
            return Some(word);
        }
    }
}
