//! Stand-in programs that a test writes and then runs, and one that waits for the test's word.

use std::path::Path;

pub(crate) use test_git_settings::{place_program, write_stand_in};

/// Shell lines that wait for the file `flag`, for a stand-in whose answer the test holds back. Code
/// that never ends its program leaves the end to the stand-in: it also ends when the flag's folder
/// goes, as it does with its test, and after 3,000 looks, which take over a minute.
pub(crate) fn until_flagged(flag: &Path) -> String {
    let folder = flag.parent().expect("a flag lies in a folder");
    format!(
        "looks=0\nwhile [ ! -e '{}' ]; do\n  [ -d '{}' ] && [ $looks -lt 3000 ] || exit 70\n  \
         looks=$((looks + 1))\n  /bin/sleep 0.02\ndone",
        flag.display(),
        folder.display()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The test that forgot to raise the flag is gone with its folder; no program stays behind it.
    #[test]
    fn a_stand_in_that_waits_ends_with_its_folder() {
        let folder = crate::test_folder::TestFolder::new("stand-in-waits");
        let elsewhere = crate::test_folder::TestFolder::new("stand-in-program");
        let program = elsewhere.join("program");
        write_stand_in(&program, &until_flagged(&folder.join("go")));
        let mut waits = std::process::Command::new(&program)
            .spawn()
            .expect("the stand-in runs");
        assert!(waits.try_wait().expect("its state").is_none());
        drop(folder);
        assert_eq!(waits.wait().expect("its end").code(), Some(70));
    }
}
