//! What is staged under a name that leaves no room for one the other side has. Git takes such a file away
//! without a word, staged text and all.

use super::*;

/// Mine, and what the other side has. Some disks alone take the last three pairs for one place.
const PAIRS: [(&str, &str); 5] = [
    ("문서/새 계획.md", "문서"),
    ("문서", "문서/새 계획.md"),
    ("Notes/a b.md", "notes"),
    ("README.md", "readme.md"),
    ("\u{1112}\u{1161}\u{11ab}/a.md", "\u{d55c}"),
];

/// How far the file was taken since it was staged.
const LATER: [&str; 3] = ["as staged", "edited on", "gone from disk"];

fn take_on(repo: &Planted, mine: &str, later: &str) {
    match later {
        "edited on" => repo.write(mine, "a day of work and more\n"),
        "gone from disk" => fs::remove_file(repo.work.join(mine)).unwrap(),
        _ => {}
    }
}

fn staged_beside(theirs: &str, mine: &str, later: &str) -> (Planted, String) {
    let repo = Planted::new("no-room", &[("a.md", "a\n")]);
    let commit = repo.branch_with(FEATURE, &[(theirs, "theirs\n")]);
    repo.write(mine, "a day of work\n");
    repo.git(&["add", "."]);
    take_on(&repo, mine, later);
    (repo, commit)
}

#[test]
fn a_staged_new_file_above_or_below_one_that_comes_is_named_and_kept() {
    for (mine, theirs) in PAIRS {
        for later in LATER {
            let (repo, commit) = staged_beside(theirs, mine, later);
            let at = Goal::NewAt {
                name: "새것".into(),
                commit,
            };
            for to in [Goal::Branch(FEATURE.into()), at] {
                let why = repo.no_way(to, ChangesGo::Bring);
                let BranchRefusal::InWay { changed, .. } = &why else {
                    panic!("{mine} {later}: {why:?}");
                };
                assert_eq!(changed.len(), 1, "{mine} {later}: {why:?}");
            }
        }
    }
}

/// The file it leaves no room for goes away there, and comes back on the way home.
#[test]
fn a_staged_new_file_in_the_place_of_one_that_goes_is_named_and_kept() {
    let repo = Planted::new("no-room-gone", &[("문서", "one\n"), ("a.md", "a\n")]);
    repo.git(&["switch", "-q", "-c", FEATURE]);
    repo.git(&["rm", "-q", "문서"]);
    repo.git(&["commit", "-q", "-m", "gone"]);
    repo.git(&["switch", "-q", "main"]);
    repo.git(&["rm", "-q", "문서"]);
    repo.write("문서/새 계획.md", "a day of work\n");
    repo.git(&["add", "."]);
    let why = repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Bring);
    assert_eq!(why, in_way(&["문서/새 계획.md"], &[], &[]));
}

#[test]
fn a_return_names_a_staged_new_file_that_leaves_it_no_room() {
    for (mine, theirs) in PAIRS {
        for later in LATER {
            // New in the stash, or an edit of a committed file that is gone since.
            for was_committed in [false, true] {
                let repo = Planted::new("no-room-return", &[("a.md", "a\n")]);
                if was_committed {
                    repo.commit(&[(theirs, "one\n")]);
                }
                repo.write(theirs, "stashed\n");
                let stash = repo.stash();
                if was_committed {
                    repo.git(&["rm", "-q", theirs]);
                    repo.git(&["commit", "-q", "-m", "gone"]);
                }
                repo.write(mine, "a day of work\n");
                repo.git(&["add", "."]);
                let first = theirs.split('/').next().unwrap();
                let has_room = fs::symlink_metadata(repo.work.join(first)).is_err();
                take_on(&repo, mine, later);
                // A new file of the stash goes to the disk alone, where nothing stands then.
                if (has_room || later == "gone from disk") && !was_committed {
                    let staged = repo.git(&["ls-files", "-s"]);
                    repo.give_back(&stash);
                    assert_eq!(repo.git(&["ls-files", "-s"]), staged);
                } else {
                    repo.no_return(&stash);
                }
            }
        }
    }
}
