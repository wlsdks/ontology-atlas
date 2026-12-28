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
    let pair = Pair::new(
        "hidden-edit",
        &[
            (&ours, "a\n"),
            (HIDDEN, "b\n"),
            ("conf/a", "a\n"),
            ("keep", "k\n"),
        ],
    );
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
fn what_git_takes_away_in_a_merge_that_fails_is_back_after_the_pull() {
    for autostash in [false, true] {
        let pair = beside_a_closed_folder("--assume-unchanged", true);
        if autostash {
            pair.scratch
                .git(&["config", "branch.main.mergeOptions", "--autostash"]);
        } else {
            // A file in the place of a committed folder, and a folder in the place of a file.
            pair.ignore("conf\nkeep/\n");
            fs::remove_dir_all(pair.here().join("conf")).unwrap();
            write(pair.here(), "conf", "mine\n");
            fs::remove_file(pair.here().join("keep")).unwrap();
            write(pair.here(), "keep/깊은 곳/key", "mine\n");
        }
        fs::set_permissions(pair.here().join(HIDDEN), fs::Permissions::from_mode(0o700)).unwrap();
        let before = pair.state();
        let failed = pair.pull();
        // Or nobody could delete the folder after a test that failed.
        set_mode(&pair, 0o755);
        let failed = failed.unwrap_err();
        assert!(failed.starts_with("git-command-failed"), "{failed}");
        assert_eq!(pair.state(), before, "{autostash}");
        let meta = fs::metadata(pair.here().join(HIDDEN)).unwrap();
        assert_eq!(meta.permissions().mode() & 0o777, 0o700);
        // Git still does not show it.
        assert_eq!(
            pair.scratch.git(&["ls-files", "-v", HIDDEN]).get(..1),
            Some("h")
        );
        assert!(!has_second_names(&pair));

        // The pull that goes well changes nothing of it either.
        pair.brings(1);
        assert_eq!(hidden(&pair), "mine\n");
        assert!(!has_second_names(&pair));
    }
}

fn has_second_names(pair: &Pair) -> bool {
    let entries = fs::read_dir(pair.here().join(".git")).unwrap();
    let mut names = entries.map(|entry| entry.unwrap().file_name());
    names.any(|name| name.to_string_lossy().starts_with("atlas-"))
}

/// The other mark, and a branch that only moves on: Git fails there too, and leaves the edit alone.
#[test]
fn a_pull_that_fails_leaves_a_hidden_edit_as_it_was() {
    for (mark, diverged) in [
        ("--skip-worktree", true),
        ("--skip-worktree", false),
        ("--assume-unchanged", false),
    ] {
        let pair = beside_a_closed_folder(mark, diverged);
        let failed = pair.pull();
        set_mode(&pair, 0o755);
        let failed = failed.unwrap_err();
        assert!(failed.starts_with("git-command-failed"), "{failed}");
        assert_eq!(hidden(&pair), "mine\n", "{mark}, {diverged}");
    }
}

/// The merge stays open for the person, and Git put nothing back.
#[test]
fn a_pull_that_stops_at_a_conflict_leaves_a_hidden_edit_and_says_so_as_before() {
    let pair = Pair::new("hidden-clash", &[("both.md", "one\n"), (HIDDEN, "b\n")]);
    pair.arrives(|other| write(other, "both.md", "theirs\n"));
    pair.scratch.commit("both.md", "ours\n");
    pair.scratch
        .git(&["update-index", "--assume-unchanged", HIDDEN]);
    write(pair.here(), HIDDEN, "mine\n");
    let stopped = pair.pull().unwrap_err();
    assert!(stopped.starts_with("pull-conflict"), "{stopped}");
    assert_eq!(hidden(&pair), "mine\n");
    assert!(!has_second_names(&pair));
}
