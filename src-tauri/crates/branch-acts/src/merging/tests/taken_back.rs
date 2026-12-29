//! The way back from a merge, while nothing came after it.

use super::*;

fn undone_to(repo: &Planted, commit: &str) -> Became<MergeUndone, BranchActFailure> {
    let here = Here {
        branch: Some("main".into()),
        head: Some(commit.into()),
    };
    assert_eq!(repo.here(), here);
    Became::Done(MergeUndone::Undone {
        here,
        not_written: Some(Vec::new()),
    })
}

fn why_not_back(repo: &Planted, undo: &ToUndo) -> BranchRefusal {
    let before = repo.everything();
    let went = undone(undo);
    let Became::Done(MergeUndone::Refused { why }) = went else {
        panic!("{went:?}");
    };
    assert_eq!(repo.everything(), before);
    why
}

#[test]
fn a_merge_goes_back_with_every_edit_and_every_staged_text_left_alone() {
    for forwards in [false, true] {
        let repo = two_sides("undo");
        if forwards {
            repo.git(&["reset", "-q", "--hard", "HEAD~1"]);
        }
        let start = repo.head();
        repo.write(".env", "SECRET");
        repo.write("새 것.md", "new\n");
        repo.write("더한 것.md", "staged\n");
        repo.git(&["add", "더한 것.md"]);
        // A merge of two sides takes no staged file along.
        if !forwards {
            repo.git(&["reset", "-q", "더한 것.md"]);
        }
        let before = repo.everything().files;
        let went = merge(&repo, AtConflict::Refuse);
        repo.git(&["add", "더한 것.md"]);
        let undo = undo_of(&repo, &went);
        assert_eq!(undone(&undo), undone_to(&repo, &start));
        assert_eq!(repo.everything().files, before);
        let staged = [
            "-c",
            "core.quotePath=false",
            "diff",
            "--cached",
            "--name-only",
        ];
        assert_eq!(repo.git(&staged), "더한 것.md");
        // Once is all there is.
        let moved = BranchRefusal::Moved { now: repo.here() };
        assert_eq!(why_not_back(&repo, &undo), moved);
        // And the same merge can be pressed for again.
        repo.git(&["reset", "-q", "더한 것.md"]);
        let again = merge(&repo, AtConflict::Refuse);
        let _ = undo_of(&repo, &again);
    }
}

#[test]
fn an_edit_that_going_back_would_touch_stands_against_it() {
    let repo = two_sides("undo-in-way");
    repo.git(&["switch", "-q", FEATURE]);
    repo.git(&["rm", "-q", ".gitignore"]);
    repo.git(&["commit", "-q", "-m", "그쪽"]);
    repo.git(&["switch", "-q", "main"]);
    let undo = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
    repo.write(NOTE, "mine\n");
    repo.write(".gitignore", "mine\n");
    let in_way = BranchRefusal::InWay {
        changed: names(&[NOTE]),
        new: names(&[".gitignore"]),
        ignored: Vec::new(),
    };
    assert_eq!(why_not_back(&repo, &undo), in_way);
}

#[test]
fn what_came_after_the_merge_stands_against_it() {
    let repo = two_sides("undo-after");
    let undo = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
    repo.git(&["commit", "-q", "--amend", "-m", "다시"]);
    let now = repo.here();
    assert_eq!(why_not_back(&repo, &undo), BranchRefusal::Moved { now });

    // The branch stands there again, and by another way.
    repo.git(&["reset", "-q", "--hard", &undo.commit]);
    assert_eq!(why_not_back(&repo, &undo), BranchRefusal::NotTheLast);

    // A page may ask for any two commits.
    let repo = two_sides("undo-none");
    let undo = ToUndo {
        vault: repo.vault(),
        branch: "main".into(),
        before: repo.git(&["rev-parse", "HEAD~1"]),
        commit: repo.head(),
    };
    assert_eq!(why_not_back(&repo, &undo), BranchRefusal::NotTheLast);
}

#[test]
fn a_merge_that_a_remote_has_as_far_as_known_here_stays() {
    let repo = two_sides("undo-sent");
    let undo = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
    repo.git(&["update-ref", "refs/remotes/origin/다른-이름", "HEAD"]);
    let on = "origin/다른-이름".to_string();
    assert_eq!(
        why_not_back(&repo, &undo),
        BranchRefusal::KnownOnRemote { on }
    );

    // A branch that only moved on to what a remote has under another name was sent by nobody here.
    let repo = two_sides("undo-forward");
    repo.git(&["reset", "-q", "--hard", "HEAD~1"]);
    let start = repo.head();
    repo.git(&["update-ref", REMOTE, FEATURE]);
    let went = pressed(&to_merge(&repo, of_origin(FEATURE), AtConflict::Refuse));
    let undo = undo_of(&repo, &went);
    repo.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
    let on = "origin/main".to_string();
    assert_eq!(
        why_not_back(&repo, &undo),
        BranchRefusal::KnownOnRemote { on }
    );
    repo.git(&["update-ref", "-d", "refs/remotes/origin/main"]);
    assert_eq!(undone(&undo), undone_to(&repo, &start));
}

/// Files another program writes as Git begins, an ignored one among them, and a Git that ends there.
#[cfg(unix)]
#[test]
fn nothing_written_on_the_way_back_is_lost() {
    let repo = Planted::new(
        "undo-meanwhile",
        &[(".gitignore", ".env\n"), (".env", "OLD")],
    );
    repo.git(&["switch", "-q", "-c", FEATURE]);
    repo.git(&["rm", "-q", ".env"]);
    repo.git(&["commit", "-q", "-m", "그쪽"]);
    repo.git(&["switch", "-q", "main"]);
    let undo = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
    let body = format!("printf SECRET > '{}/.env'", repo.work.display());
    let went = repo.beside("switch", &body, || undone(&undo));
    assert_eq!(repo.text(".env"), "SECRET", "{went:?}");
    assert_eq!(repo.head(), undo.commit, "{went:?}");
    fs::remove_file(repo.work.join(".env")).unwrap();

    // Git ends once the files are back: the branch follows all the same.
    let ended = "git \"$@\" >/dev/null 2>&1; kill -9 $$";
    let went = repo.beside("switch", ended, || undone(&undo));
    assert_eq!(went, undone_to(&repo, &undo.before));

    // The branch cannot follow, as where another program holds its lock.
    let undo = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
    let went = repo.beside("update-ref", "exit 1", || undone(&undo));
    let here = Here {
        branch: None,
        head: Some(undo.before.clone()),
    };
    assert_eq!(
        went,
        Became::Done(MergeUndone::OnlyFiles {
            here,
            not_written: Some(Vec::new())
        })
    );
    assert_eq!(git_in(&repo.work, &["rev-parse", "main"]), undo.commit);
}

/// Saved again between the look and a Git that does nothing: the same files are uncommitted, and one has
/// another text, so nobody says that nothing changed.
#[cfg(unix)]
#[test]
fn a_way_back_that_did_not_begin_says_so_only_where_each_text_is_as_before() {
    for is_saved in [false, true] {
        let repo = two_sides("undo-compared");
        repo.write("b.md", "mine\n");
        let undo = undo_of(&repo, &merge(&repo, AtConflict::Refuse));
        let work = repo.work.display();
        let save = if is_saved { "echo again" } else { ":" };
        let body = format!("(cd '{work}'; [ '{save}' = : ] || {save} > b.md); exit 1");
        let went = repo.beside("switch", &body, || undone(&undo));
        assert_eq!(went == Became::Unknown, is_saved, "{went:?}");
        assert_eq!(repo.head(), undo.commit);
    }
}
