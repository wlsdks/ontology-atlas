//! Edits of files Git was told not to look at, beside a pull that fails on the way.

use std::os::unix::fs::PermissionsExt;

use super::*;

const HIDDEN: &str = "숨긴 것.md";
const FOLDER: &str = "우리 문서";

/// `HIDDEN` has an edit under `mark`. The commits that arrive write into `FOLDER`, and `FOLDER` takes
/// no file.
fn beside_a_closed_folder(mark: &str, diverged: bool) -> Pair {
    let theirs = format!("{FOLDER}/그쪽 것.md");
    let ours = format!("{FOLDER}/a.md");
    let pair = Pair::new("hidden-edit", &[(&ours, "a\n"), (HIDDEN, "b\n")]);
    pair.arrives(|other| write(other, &theirs, "theirs\n"));
    if diverged {
        pair.diverge();
    }
    pair.scratch.git(&["update-index", mark, HIDDEN]);
    write(pair.here(), HIDDEN, "mine\n");
    set_mode(&pair, 0o555);
    pair
}

fn set_mode(pair: &Pair, mode: u32) {
    let folder = pair.here().join(FOLDER);
    fs::set_permissions(folder, fs::Permissions::from_mode(mode)).unwrap();
}

fn hidden(pair: &Pair) -> String {
    fs::read_to_string(pair.here().join(HIDDEN)).unwrap()
}

/// Git gives such a merge up only after it began, and puts every tracked file back as committed.
#[test]
fn an_edit_git_would_put_back_in_a_merge_that_fails_stops_the_pull() {
    let pair = beside_a_closed_folder("--assume-unchanged", true);
    pair.stops_for(&[HIDDEN]);
    assert_eq!(hidden(&pair), "mine\n");

    // Moved away, as the page says, it holds nothing up.
    set_mode(&pair, 0o755);
    fs::rename(pair.here().join(HIDDEN), pair.here().join("옮긴 것.md")).unwrap();
    pair.brings(1);
}

/// The other mark, and a branch that only moves on: Git fails there too, and leaves the edit alone.
#[test]
fn a_pull_that_fails_and_leaves_a_hidden_edit_is_not_stopped_for_it() {
    for (mark, diverged) in [
        ("--skip-worktree", true),
        ("--skip-worktree", false),
        ("--assume-unchanged", false),
    ] {
        let pair = beside_a_closed_folder(mark, diverged);
        let failed = pair.pull().unwrap_err();
        assert!(failed.starts_with("git-command-failed"), "{failed}");
        assert_eq!(hidden(&pair), "mine\n", "{mark}, {diverged}");
        set_mode(&pair, 0o755);
    }
}
