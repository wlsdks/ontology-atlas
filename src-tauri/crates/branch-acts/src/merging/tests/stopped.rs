//! A merge that Git gives up or that is ended on the way. No text is lost, and the answer says what is.

use std::collections::BTreeSet;
use std::os::unix::fs::PermissionsExt;

use super::hooks::hook;
use super::*;

/// Two sides, with an edit, a new file and an ignored one that the merge leaves alone.
fn with_edits(label: &str) -> Planted {
    let repo = two_sides(label);
    repo.write("b.md", "mine\n");
    repo.write("새 것.md", "new\n");
    repo.write(".env", "SECRET");
    repo
}

fn lost(before: &BTreeSet<Vec<u8>>, repo: &Planted) -> Vec<String> {
    let now = repo.texts();
    let lost = before.difference(&now);
    lost.map(|text| String::from_utf8_lossy(text).into_owned())
        .collect()
}

/// The person's own texts.
fn mine(repo: &Planted) -> [String; 3] {
    ["b.md", "새 것.md", ".env"].map(|name| repo.text(name))
}

const MINE: [&str; 3] = ["mine\n", "new\n", "SECRET"];

#[test]
fn a_git_that_never_began_changed_nothing() {
    let repo = with_edits("merge-refuses");
    let before = repo.everything();
    let went = repo.beside(AT_THE_MERGE, "exit 1", || merge(&repo, AtConflict::Refuse));
    let nothing = BranchMerged::GivenUp {
        left: Vec::new(),
        kept: Vec::new(),
        changed: Vec::new(),
        said: Vec::new(),
    };
    assert_eq!(went, Became::Done(nothing));
    assert_eq!(repo.everything(), before);
}

/// Ended before it noted that a merge is under way, with all of it staged.
#[test]
fn a_git_ended_in_the_first_hook_is_taken_back() {
    let repo = with_edits("merge-killed");
    let before = repo.everything();
    hook(&repo, "pre-merge-commit", "kill -9 $PPID");
    let went = merge(&repo, AtConflict::Refuse);
    assert_eq!(went, Became::Done(BranchMerged::TakenBack));
    assert_eq!(repo.everything(), before);
}

#[test]
fn a_git_ended_after_the_commit_is_told_as_merged() {
    let repo = with_edits("merge-after");
    hook(&repo, "post-merge", "kill -9 $PPID");
    let went = merge(&repo, AtConflict::Refuse);
    assert!(
        matches!(
            &went,
            Became::Done(BranchMerged::Merged {
                how: MergeWay::Merge,
                ..
            })
        ),
        "{went:?}"
    );
    assert_eq!(mine(&repo), MINE);
}

/// Git cannot write there: it gives the merge up, takes every tracked file back and puts the edits over.
#[test]
fn a_folder_that_takes_no_file_costs_no_text() {
    let repo = Planted::new("merge-fixed", &[("b.md", "b\n"), ("문서/a.md", "a\n")]);
    repo.branch_with(FEATURE, &[("문서/그쪽 것.md", "theirs\n"), ("c.md", "c\n")]);
    repo.commit(&[("d.md", "d\n")]);
    repo.write("b.md", "mine\n");
    repo.write("새 것.md", "new\n");
    repo.write(".env", "SECRET");
    // An edit Git was told not to show.
    repo.git(&["update-index", "--assume-unchanged", "d.md"]);
    repo.write("d.md", "hidden\n");
    let before = repo.texts();
    let mode = |mode| {
        fs::set_permissions(repo.work.join("문서"), fs::Permissions::from_mode(mode)).unwrap();
    };
    mode(0o555);
    let went = merge(&repo, AtConflict::Refuse);
    mode(0o755);
    assert_eq!(lost(&before, &repo), Vec::<String>::new(), "{went:?}");
    assert_eq!(mine(&repo), MINE, "{went:?}");
    let Became::Done(BranchMerged::GivenUp {
        left,
        kept,
        changed,
        said,
    }) = &went
    else {
        panic!("{went:?}");
    };
    assert_eq!((left, changed), (&names(&["c.md"]), &Vec::new()));
    assert_eq!(kept, &[]);
    assert!(
        said.iter().any(|it| it.contains("Permission denied")),
        "{said:?}"
    );
    assert_eq!(repo.here().branch.as_deref(), Some("main"));
    assert_eq!(repo.text("d.md"), "hidden\n");
    let marks = repo.git(&["ls-files", "-v", "d.md"]);
    assert_eq!(marks, "h d.md");

    // With the folder open, and without what Git left of the first try, the same merge goes well.
    fs::remove_file(repo.work.join("c.md")).unwrap();
    let went = merge(&repo, AtConflict::Refuse);
    let is_merged = matches!(went, Became::Done(BranchMerged::Merged { .. }));
    assert!(is_merged, "{went:?}");
    assert_eq!(repo.text("d.md"), "hidden\n");
}

/// Another program writes a file of the merge as Git begins.
#[test]
fn a_file_written_since_the_look_is_not_written_over() {
    for name in ["그쪽 것.md", NOTE] {
        let repo = with_edits("merge-meanwhile");
        let body = format!("printf later > '{}/{name}'", repo.work.display());
        let went = repo.beside(AT_THE_MERGE, &body, || merge(&repo, AtConflict::Refuse));
        assert_eq!(repo.text(name), "later", "{went:?}");
        assert_eq!(mine(&repo), MINE, "{went:?}");
        assert!(
            matches!(
                &went,
                Became::Done(BranchMerged::GivenUp { .. } | BranchMerged::Refused { .. })
            ),
            "{went:?}"
        );
    }
}

/// Git's own way back fails too: it writes the last commit's text over each edit until it comes to a
/// file it cannot replace, or finds another Git's lock as it puts the edits over.
#[test]
fn edits_that_git_itself_does_not_bring_back_are_on_the_list_of_stashes() {
    let finder = cfg!(target_os = "macos").then_some("finder");
    let mut ways: Vec<_> = ["folder", "git"].into_iter().chain(finder).collect();
    let mut late = 0;
    while let Some(how) = ways.pop() {
        let is_locked = how == "git";
        let repo = Planted::new("merge-half-back", &[("b.md", "b\n"), ("문서/a.md", "a\n")]);
        repo.branch_with(FEATURE, &[("문서/a.md", "theirs\n"), ("c.md", "c\n")]);
        repo.commit(&[("d.md", "d\n"), ("문서/e.md", "e\n")]);
        repo.write("b.md", "mine\n");
        if !is_locked {
            repo.write("문서/e.md", "mine too\n");
        }
        repo.write("새 것.md", "new\n");
        let before = repo.texts();
        let mode = |mode| {
            fs::set_permissions(repo.work.join("문서"), fs::Permissions::from_mode(mode)).unwrap();
        };
        // The other Git begins once the edit is gone, and works for longer than this one waits.
        let other = format!(
            "cd '{}'; {{ ( said=mine; while [ \"$said\" = mine ]; do read said < b.md; done; set -C; \
             until : > .git/index.lock; do :; done; sleep 2; rm -f .git/index.lock ) \
             > /dev/null 2>&1 & }}",
            repo.work.display()
        );
        // As the Finder locks a file.
        let flag = |flag: &str| {
            for name in ["문서/a.md", "문서/e.md"] {
                let mut chflags = std::process::Command::new("/usr/bin/chflags");
                let run = chflags.arg(flag).arg(repo.work.join(name)).status();
                assert!(run.unwrap().success());
            }
        };
        if how == "finder" {
            flag("uchg");
        } else {
            mode(0o555);
        }
        let press = || merge(&repo, AtConflict::Refuse);
        let went = if is_locked {
            repo.beside(AT_THE_MERGE, &other, press)
        } else {
            press()
        };
        mode(0o755);
        if how == "finder" {
            flag("nouchg");
        }
        while repo.work.join(".git/index.lock").exists() {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        // On a slow computer the other Git comes too late: the edit is at its place again, staged or not.
        if is_locked && let Became::Done(BranchMerged::GivenUp { .. }) = &went {
            assert_eq!(
                fs::read_to_string(repo.work.join("b.md")).unwrap(),
                "mine\n",
                "{went:?}"
            );
            assert_eq!(repo.stashes(), Vec::<String>::new());
            late += 1;
            assert!(late < 20, "the other Git never had the index in time");
            ways.push(how);
            continue;
        }
        let Became::Done(BranchMerged::OnlyStashed { stash, kept, .. }) = &went else {
            panic!("{how}: {went:?}");
        };
        assert_eq!(repo.stashes(), std::slice::from_ref(stash));
        assert_eq!(repo.git(&["show", &format!("{stash}:b.md")]), "mine");
        assert_eq!(kept, &[]);
        assert_eq!(lost(&before, &repo), Vec::<String>::new());
    }
}

/// Two loops of `git status`, each of which takes the index for a moment, beside 60 merges that fail.
#[test]
#[ignore = "it takes minutes"]
fn no_edit_is_lost_beside_loops_of_git_status() {
    let mut answers = std::collections::BTreeMap::new();
    for run in 0..60 {
        let repo = Planted::new("merge-loops", &[("b.md", "b\n"), ("문서/a.md", "a\n")]);
        repo.branch_with(FEATURE, &[("문서/a.md", "theirs\n"), ("c.md", "c\n")]);
        repo.commit(&[("d.md", "d\n")]);
        repo.write("b.md", "mine\n");
        repo.write("d.md", "mine too\n");
        let asked = to_merge(&repo, local(FEATURE), AtConflict::Refuse);
        let mut before = repo.texts();
        // Git's own way back can end with the edits staged as well. What the last commit has is not lost
        // where the index no longer has it.
        before.retain(|text| !matches!(&text[..], b"b\n" | b"d\n"));
        let folder = repo.work.join("문서");
        fs::set_permissions(&folder, fs::Permissions::from_mode(0o555)).unwrap();
        let is_over = std::sync::atomic::AtomicBool::new(false);
        let went = std::thread::scope(|scope| {
            for _ in 0..2 {
                scope.spawn(|| {
                    while !is_over.load(std::sync::atomic::Ordering::Relaxed) {
                        run_in(&repo.work, &["status", "--short"]);
                    }
                });
            }
            let went = pressed(&asked);
            is_over.store(true, std::sync::atomic::Ordering::Relaxed);
            went
        });
        fs::set_permissions(&folder, fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(
            lost(&before, &repo),
            Vec::<String>::new(),
            "{run}: {went:?}"
        );
        let word = format!("{went:?}");
        let word = word.split([' ', '{']).take(1).collect::<String>();
        *answers.entry(word).or_insert(0) += 1;
    }
    eprintln!("60 merges: {answers:?}");
}
