//! Atlas ends in the middle of a merge or of its way back, or another program writes there. Each text is
//! in the folder still, or in a place the next press names.

use std::collections::BTreeSet;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::Command;

use confined_files::fault_points::{Fault, FaultRun};

use super::*;
use crate::merging::undoing::last_merge;

const WORK: &str = "ATLAS_CRASH_WORK";
const DOES: &str = "ATLAS_CRASH_DOES";
const DIES: &str = "ATLAS_TEST_FAULT";
const DIED: i32 = 9;

const HIDDEN: &str = "hidden\n";

/// Beside what the merge touches: an edit, a new file, an ignored one, and an edit Git was told not to
/// show.
fn with_hidden(repo: Planted) -> Planted {
    repo.commit(&[("d.md", "d\n"), ("e.md", "e\n"), (".gitignore", ".env\n")]);
    repo.write("e.md", "mine\n");
    repo.write("새 것.md", "new\n");
    repo.write(".env", "SECRET");
    repo.git(&["update-index", "--assume-unchanged", "d.md"]);
    repo.write("d.md", HIDDEN);
    repo
}

/// Git gives this merge up while the folder it writes into is closed.
fn that_git_gives_up() -> Planted {
    let repo = Planted::new("merge-cut-given-up", &[("문서/a.md", "a\n")]);
    repo.branch_with(FEATURE, &[("문서/그쪽 것.md", "theirs\n"), ("c.md", "c\n")]);
    with_hidden(repo)
}

/// The same, and Git's own way back stops at a file it cannot replace, so that `e.md` is as committed.
fn that_git_leaves_half_back() -> Planted {
    let repo = Planted::new("merge-cut-half-back", &[("문서/a.md", "a\n")]);
    repo.branch_with(FEATURE, &[("문서/a.md", "theirs\n"), ("c.md", "c\n")]);
    repo.commit(&[("문서/z.md", "z\n")]);
    let repo = with_hidden(repo);
    repo.write("문서/z.md", "mine\n");
    close(&repo, 0o555);
    repo
}

fn close(repo: &Planted, mode: u32) {
    let folder = repo.work.join("문서");
    fs::set_permissions(folder, fs::Permissions::from_mode(mode)).unwrap();
}

/// What earlier presses left in Git's folder.
fn second_names_of(repo: &Planted) -> Vec<PathBuf> {
    let all = fs::read_dir(repo.work.join(".git")).unwrap();
    let all = all.map(|entry| entry.unwrap().path());
    all.filter(|path| {
        let name = path.file_name().unwrap().to_string_lossy();
        name.starts_with("atlas-second-names")
    })
    .collect()
}

/// Of `before`, in no file, no commit, no stash and under no second name.
fn lost(before: &BTreeSet<Vec<u8>>, repo: &Planted) -> Vec<String> {
    let mut now = repo.texts();
    for folder in second_names_of(repo) {
        let all = fs::read_dir(folder).unwrap();
        now.extend(all.map(|entry| fs::read(entry.unwrap().path()).unwrap()));
    }
    // What a commit has besides is not the person's to lose.
    let mine = before.iter().filter(|text| {
        [HIDDEN, "mine\n", "new\n", "SECRET"].contains(&&*String::from_utf8_lossy(text))
    });
    let lost = mine.filter(|text| !now.contains(*text));
    lost.map(|text| String::from_utf8_lossy(text).into_owned())
        .collect()
}

/// Whether another Atlas that `does` one press got as far as the step `at`, and ended there.
fn dies(repo: &Planted, does: &str, at: usize) -> bool {
    let atlas = Command::new(std::env::current_exe().unwrap())
        .args(["merging::tests::cut_off::another_atlas_at_work"])
        .args(["--ignored", "--exact", "--nocapture"])
        .env(WORK, &repo.work)
        .env(DOES, does)
        .env(DIES, format!("dies:{at}:{}", repo.work.display()))
        .output()
        .unwrap();
    let has_died = atlas.status.code() == Some(DIED);
    assert!(has_died || atlas.status.success(), "{atlas:?}");
    has_died
}

#[test]
#[ignore = "another test starts it, and it dies"]
fn another_atlas_at_work() {
    let repo = Planted::at(PathBuf::from(std::env::var(WORK).unwrap()));
    if std::env::var(DOES).unwrap() == "merge" {
        let asked = to_merge(&repo, local(FEATURE), AtConflict::StopThere);
        let Ok(Ok(plan)) = asked.look() else {
            panic!("nothing stands against it");
        };
        // As the act log is told.
        let notes = |copy: &str| fs::write(repo.work.join("../noted"), copy).is_ok();
        println!("{:?}", asked.merge(&a_turn(), &plan, &notes));
        return;
    }
    let last = last_merge(repo.vault()).unwrap().merge.unwrap();
    let undo = ToUndo {
        vault: repo.vault(),
        branch: last.branch,
        before: last.before,
        commit: last.commit,
    };
    println!("{:?}", undone(&undo));
}

/// Runs `then` for each step a merge of `made` can end at, and answers how many there were.
fn at_each_step(made: impl Fn() -> Planted, does: &str, then: impl Fn(&Planted, usize)) -> usize {
    for at in 0.. {
        let repo = made();
        let before = repo.texts();
        let has_died = dies(&repo, does, at);
        // Or nobody could delete it after the test.
        if repo.work.join("문서").exists() {
            close(&repo, 0o755);
        }
        assert_eq!(lost(&before, &repo), Vec::<String>::new(), "at {at}");
        if !has_died {
            return at;
        }
        then(&repo, at);
    }
    unreachable!("it ends at some step")
}

#[test]
fn a_merge_cut_off_before_or_after_git_leaves_all_and_the_next_press_goes_on() {
    let made = || with_hidden(two_sides("merge-cut"));
    let steps = at_each_step(made, "merge", |repo, at| {
        assert_eq!(repo.text("d.md"), HIDDEN);
        assert_eq!(repo.text("e.md"), "mine\n");
        assert_eq!(second_names_of(repo).len(), 1);
        if at == 0 {
            // Git had not begun, so the press is pressed again, and clears what the first one left.
            assert_eq!(last_merge(repo.vault()).unwrap().merge, None);
            let went = merge(repo, AtConflict::Refuse);
            let Became::Done(BranchMerged::Merged { kept, .. }) = &went else {
                panic!("{went:?}");
            };
            assert!(kept.is_empty(), "{went:?}");
            assert_eq!(second_names_of(repo), Vec::<PathBuf>::new());
        } else {
            // It is merged, and the way back is found without anybody's word.
            let last = last_merge(repo.vault()).unwrap().merge.unwrap();
            assert_eq!(last.against, None);
        }
        assert_eq!(repo.text("d.md"), HIDDEN);
    });
    assert_eq!(steps, 2);
}

#[test]
fn a_merge_cut_off_at_a_conflict_is_open_as_git_leaves_it() {
    let made = || with_hidden(clash("merge-cut-clash"));
    at_each_step(made, "merge", |repo, at| {
        assert_eq!(repo.text("d.md"), HIDDEN);
        assert_eq!(repo.work.join(".git/MERGE_HEAD").exists(), at == 1);
        if at == 1 {
            repo.git(&["merge", "--abort"]);
            assert_eq!(repo.text("e.md"), "mine\n");
        }
        let went = merge(repo, AtConflict::StopThere);
        let is_open = matches!(went, Became::Done(BranchMerged::Stopped { .. }));
        assert!(is_open, "{went:?}");
        assert_eq!(second_names_of(repo), Vec::<PathBuf>::new());
        assert_eq!(repo.text("d.md"), HIDDEN);
    });
}

/// Git took the hidden edit away then, and only the second name has it.
#[test]
fn a_text_of_a_merge_cut_off_as_git_gave_it_up_is_named_by_the_next_one() {
    at_each_step(that_git_leaves_half_back, "merge", |repo, at| {
        let noted = fs::read_to_string(repo.dir.join("noted")).unwrap();
        assert_eq!(repo.git(&["show", &format!("{noted}:e.md")]), "mine");
        let stood = repo.text("d.md");
        assert_eq!(stood == HIDDEN, at == 0);
        if at > 0 {
            // A look tells it too, and changes nothing.
            let aside = BranchRefusal::EditsAside {
                commits: names(&[&noted]),
            };
            assert_eq!(looked(repo, &local(FEATURE)).against, Some(aside));
            // First of the edits that only the note names.
            let refused = merge(repo, AtConflict::Refuse);
            let why = found(&[&noted]);
            assert_eq!(refused, Became::Done(BranchMerged::Refused { why }));
            assert_eq!(repo.stashes(), names(&[&noted]));
        }
        // Git can leave a new file of the other side in place.
        if repo.work.join("c.md").exists() {
            let left = BranchRefusal::LeftByMerge {
                files: names(&["c.md"]),
            };
            assert_eq!(why_not(repo, AtConflict::Refuse), left);
            fs::remove_file(repo.work.join("c.md")).unwrap();
        }
        let went = merge(repo, AtConflict::Refuse);
        let Became::Done(BranchMerged::Merged { kept, .. }) = &went else {
            panic!("{went:?}");
        };
        let told: Vec<_> = kept
            .iter()
            .map(|it| (it.name.as_str(), fs::read_to_string(&it.held_by).unwrap()))
            .collect();
        if at == 0 {
            assert_eq!(told, []);
        } else {
            assert_eq!(told, [("d.md", HIDDEN.to_string())]);
        }
        assert_eq!(repo.text("d.md"), stood);
    });
}

fn found(stashes: &[&str]) -> BranchRefusal {
    let found = FoundAside {
        stashes: names(stashes),
        ..FoundAside::default()
    };
    BranchRefusal::FoundAside { found }
}

/// A Pull asks this first, whatever act left the note.
#[test]
fn a_pull_finds_the_edits_of_a_merge_that_was_cut_off() {
    at_each_step(that_git_leaves_half_back, "merge", |repo, at| {
        let noted = fs::read_to_string(repo.dir.join("noted")).unwrap();
        for press in 0..2 {
            let left = left_before(&a_turn(), &repo.work).unwrap();
            let told = usize::from(at > 0 && press == 0);
            assert_eq!(left.stashes, vec![noted.clone(); told]);
            assert_eq!(left.commits, Vec::<String>::new());
        }
        assert_eq!(repo.stashes().len(), usize::from(at > 0));
    });
}

/// The note as a Pull writes it, which was ended once Git had put its own text back.
#[test]
fn a_merge_finds_the_edits_of_a_pull_that_was_cut_off() {
    let repo = with_hidden(two_sides("merge-after-pull"));
    let edits = SeenEdits::hold(&a_turn(), &repo.work).unwrap().unwrap();
    let mut second_names = SecondNames::of(&repo.work, Vec::new(), false)
        .unwrap()
        .unwrap();
    second_names.note_edits(edits.commit()).unwrap();
    drop(second_names);
    repo.git(&["checkout", "-q", "--", "e.md"]);
    let why = merge(&repo, AtConflict::Refuse);
    let told = BranchMerged::Refused {
        why: found(&[edits.commit()]),
    };
    assert_eq!(why, Became::Done(told));
    assert_eq!(repo.stashes(), names(&[edits.commit()]));
    let went = merge(&repo, AtConflict::Refuse);
    assert!(
        matches!(went, Became::Done(BranchMerged::Merged { .. })),
        "{went:?}"
    );
    assert_eq!(second_names_of(&repo), Vec::<PathBuf>::new());
}

#[test]
fn a_way_back_cut_off_at_any_step_leaves_the_files_as_before_the_merge() {
    let made = || {
        let repo = with_hidden(two_sides("merge-cut-back"));
        let went = merge(&repo, AtConflict::Refuse);
        assert!(matches!(went, Became::Done(BranchMerged::Merged { .. })));
        repo
    };
    let steps = at_each_step(made, "undo", |repo, at| {
        assert_eq!(repo.here().branch, None);
        assert!(!repo.work.join("그쪽 것.md").exists());
        assert_eq!(repo.text("d.md"), HIDDEN);
        assert_eq!(repo.text("e.md"), "mine\n");
        // The branch has the merge still, or is back too.
        let is_merged = repo
            .git(&["branch", "--contains", FEATURE])
            .contains("main");
        assert_eq!(is_merged, at == 0);
        repo.git(&["switch", "-q", "main"]);
        assert_eq!(repo.work.join("그쪽 것.md").exists(), is_merged);
    });
    assert_eq!(steps, 2);
}

#[test]
fn a_merge_that_the_act_log_cannot_note_is_not_begun() {
    let repo = with_hidden(two_sides("merge-unnoted"));
    let before = repo.everything();
    let asked = to_merge(&repo, local(FEATURE), AtConflict::Refuse);
    let plan = asked.look().unwrap().unwrap();
    let went = asked.merge(&a_turn(), &plan, &|_| false);
    assert_eq!(went, Became::NotDone(BranchActFailure::NotRecorded));
    assert_eq!(repo.everything(), before);
    assert_eq!(second_names_of(&repo), Vec::<PathBuf>::new());
}

/// `other` runs once Git gave the merge up.
fn given_up_beside(repo: &Planted, other: impl FnOnce() + Send + 'static) -> Ended {
    close(repo, 0o555);
    let run = FaultRun::under(&repo.work, 1, Fault::Meanwhile(Box::new(other)));
    let went = merge(repo, AtConflict::Refuse);
    assert!(run.reached().is_some());
    drop(run);
    close(repo, 0o755);
    went
}

#[test]
fn a_newer_text_in_the_place_of_one_that_git_took_stays_and_both_are_told() {
    let repo = that_git_gives_up();
    let place = repo.work.join("d.md");
    let went = given_up_beside(&repo, move || fs::write(place, "newer\n").unwrap());
    let Became::Done(BranchMerged::GivenUp {
        left, kept: files, ..
    }) = &went
    else {
        panic!("{went:?}");
    };
    assert_eq!(*left, names(&["c.md"]));
    assert_eq!(repo.text("d.md"), "newer\n");
    assert_eq!(repo.text("e.md"), "mine\n");
    let [file] = files.as_slice() else {
        panic!("{went:?}");
    };
    assert_eq!(file.name, "d.md");
    assert_eq!(fs::read_to_string(&file.held_by).unwrap(), HIDDEN);
}

/// An agent saves the file right after Atlas read which one is Git's, and before it takes that away.
#[test]
fn a_save_as_the_text_goes_back_is_in_no_moment_nowhere() {
    for save in [
        "printf 'saved\\n' > d.md",
        "printf 'saved\\n' > t; mv t d.md",
    ] {
        let repo = that_git_gives_up();
        close(&repo, 0o555);
        let (own, path) = (
            repo.work.with_file_name("own"),
            std::env::var("PATH").unwrap(),
        );
        fs::create_dir_all(&own).unwrap();
        // `ls-files -z` alone is the last question of that look.
        let body = format!(
            "PATH='{path}'; export PATH; cd '{work}' || exit; at='{own}'\n\
             case \" $* \" in *' --no-overwrite-ignore '*) : > \"$at/merged\";;\n\
             *' ls-files -z '*) if [ -e \"$at/merged\" ] && [ ! -e \"$at/saved\" ]; then\n\
             git \"$@\"; said=$?; : > \"$at/saved\"; {save}; exit $said; fi;; esac\n\
             exec git \"$@\"",
            work = repo.work.display(),
            own = own.display()
        );
        test_git_settings::write_stand_in(&own.join("git"), &body);
        let went = {
            let _own =
                git_calls::test_git::stand_in::install(&own, std::time::Duration::from_mins(1));
            merge(&repo, AtConflict::Refuse)
        };
        close(&repo, 0o755);
        assert!(own.join("saved").exists(), "{went:?}");
        let Became::Done(BranchMerged::GivenUp { kept, .. }) = &went else {
            panic!("{went:?}");
        };
        let mut texts = vec![repo.text("d.md")];
        texts.extend(
            kept.iter()
                .map(|it| fs::read_to_string(&it.held_by).unwrap()),
        );
        texts.sort();
        assert_eq!(texts, [HIDDEN, "saved\n"], "{went:?}");
        assert_eq!(kept[0].name, "d.md");
    }
}

#[test]
fn an_edit_that_did_not_come_back_is_on_the_list_of_stashes() {
    let repo = that_git_gives_up();
    let (before, work) = (repo.texts(), repo.work.clone());
    let went = given_up_beside(&repo, move || {
        git_in(&work, &["checkout", "-q", "--", "e.md"]);
        fs::write(work.join("d.md"), "newer\n").unwrap();
    });
    let Became::Done(BranchMerged::OnlyStashed { stash, kept, .. }) = &went else {
        panic!("{went:?}");
    };
    assert_eq!(repo.git(&["show", &format!("{stash}:e.md")]), "mine");
    assert_eq!(repo.git(&["rev-parse", "stash@{0}"]), *stash);
    assert_eq!(kept.len(), 1, "{went:?}");
    assert_eq!(lost(&before, &repo), Vec::<String>::new());
}
