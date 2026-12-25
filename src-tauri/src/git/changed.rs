use std::path::Path;

use act_door::Turn;
use hardened_git::GitRunError;

use super::runner::run_own_change;

/// How one change Git makes on this computer ended.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Changed<Now> {
    Done,
    /// Git refused it, or never began.
    NotDone,
    /// Git was ended on the way, with what is there now.
    CannotTell(Now),
}

/// Runs one local change to its end or its deadline; `now` is read only where the ending cannot be
/// told from Git's answer.
pub(crate) fn changed<Now>(
    turn: &Turn,
    cwd: &Path,
    args: &[&str],
    now: impl FnOnce() -> Now,
) -> Changed<Now> {
    match run_own_change(turn, cwd, args) {
        Ok(output) if output.success() => Changed::Done,
        Ok(output) if output.code.is_some() => Changed::NotDone,
        Err(GitRunError::Hardening(_) | GitRunError::Spawn(_)) => Changed::NotDone,
        // A signal ended it.
        Ok(_) | Err(GitRunError::TimedOut | GitRunError::Stopped | GitRunError::OutputTooLarge) => {
            Changed::CannotTell(now())
        }
    }
}

// The stand-in is a shell script.
#[cfg(all(test, unix))]
mod tests {
    use std::fs;
    use std::time::Duration;

    use super::*;
    use crate::test_git::stand_in;

    #[test]
    fn a_change_ended_on_the_way_is_told_apart_from_one_git_refused() {
        let folder = crate::test_folder::TestFolder::canonical("git-changed");
        let set = ["config", "atlas.made", "yes"];
        let is_set = || {
            fs::read_to_string(folder.join(".git/config"))
                .unwrap()
                .contains("made")
        };
        let turn = crate::test_git::a_turn();
        let ended = |args: &[&str]| changed(&turn, &folder, args, is_set);

        assert_eq!(
            changed(&turn, &folder, &["init", "-q", "-b", "main"], || ()),
            Changed::Done
        );
        assert_eq!(
            ended(&["update-ref", "-d", "refs/heads/none", &"1".repeat(40)]),
            Changed::NotDone
        );

        let stand_ins = folder.join("stand-ins");
        fs::create_dir_all(&stand_ins).unwrap();
        stand_in::git_that_never_finishes(&stand_ins, "atlas.made");
        {
            let _installed = stand_in::install(&stand_ins, Duration::from_secs(1));
            assert_eq!(ended(&set), Changed::CannotTell(false));
        }
        assert_eq!(ended(&set), Changed::Done);
    }
}
