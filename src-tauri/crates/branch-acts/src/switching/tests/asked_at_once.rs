//! What a switch asks Git: each question once, and at the same time where neither answer rests on the
//! other. Counted by calls, and by calls that wait for each other, never by a clock.

use shown_changes::test_support::random_folder::{Dice, changes_of, seeds, shared};

use super::*;
use crate::here::require_nothing_unfinished;

fn with_edits(label: &str) -> Planted {
    let repo = Planted::new(label, &[(NOTE, "one\n"), ("b.md", "b\n")]);
    repo.branch_with(FEATURE, &[("b.md", "theirs\n"), ("c.md", "c\n")]);
    repo.write(NOTE, "mine\n");
    repo.write("새 것.md", "new\n");
    repo
}

#[cfg(unix)]
#[test]
fn a_switch_compares_the_disk_no_more_often_than_it_has_to() {
    let repo = with_edits("asked-once");
    let (went, asked) = repo.asked(|| repo.switch(FEATURE, ChangesGo::Bring));
    assert_eq!(went, switched(FEATURE));
    let times = |word: &str| asked.iter().filter(|it| it.contains(word)).count();
    let of_the_disk = " --ignore-submodules=all HEAD";
    // What would be written over, what is there before, and what is there after.
    assert_eq!(times(of_the_disk), 3, "{asked:#?}");
    assert_eq!(times(" --diff-filter=U"), 0, "{asked:#?}");
    assert_eq!(times(" ls-files -v "), 1, "{asked:#?}");
    assert_eq!(times(" --others "), 1, "{asked:#?}");
    // A mark hides an edit from a comparison made after it, so the marks are read later.
    let at = |word: &str| asked.iter().position(|it| it.contains(word)).unwrap();
    assert!(at(" ls-files -v ") > at(of_the_disk), "{asked:#?}");
    assert!(at(" ls-files -v ") > at(" --cached HEAD"), "{asked:#?}");
    assert!(at(" --others ") > at(" ls-files -v "), "{asked:#?}");
}

/// Git's own answers wait here until the other question was asked too.
#[cfg(unix)]
#[test]
fn the_questions_that_need_nothing_of_each_other_are_asked_at_once() {
    let repo = with_edits("asked-at-once");
    let met = repo.dir.join("met");
    fs::create_dir_all(&met).unwrap();
    let body = format!(
        r#"cd_met='{}'
meets() {{ : > "$cd_met/$1"; n=0; until [ -e "$cd_met/$2" ]; do n=$((n+1)); [ $n -gt 500 ] && exit 1; sleep 0.02; done; }}
case "$*" in
  *" --cached HEAD"*) if mkdir "$cd_met/first" 2>/dev/null; then meets staged disk; else meets before new; fi ;;
  *" --ignore-submodules=all HEAD"*) [ -e "$cd_met/disk" ] || meets disk staged ;;
  *" --others "*) meets new before ;;
  *" --unmerged "*) meets unmerged tip ;;
  *" --verify "*) [ -e "$cd_met/tip" ] || meets tip unmerged ;;
esac"#,
        met.display()
    );
    let went = repo.before_each(&body, || repo.switch(FEATURE, ChangesGo::Bring));
    assert_eq!(went, switched(FEATURE));
    for name in ["staged", "disk", "before", "new", "unmerged", "tip"] {
        assert!(met.join(name).exists(), "{name} was not asked");
    }
}

/// By hand, over many: `ATLAS_FOLDERS=1000 cargo test -p branch-acts asked_at_once`.
#[test]
fn the_files_in_conflict_are_those_of_git_diff() {
    let mut in_conflict = 0;
    for seed in seeds(24) {
        let mut dice = Dice::of(seed);
        let shared = shared();
        let files: Vec<_> = shared.iter().map(|(name, text)| (*name, &**text)).collect();
        let repo = Planted::new("unmerged-by-chance", &files);
        let mut commit = |side: &str| {
            changes_of(side, &mut dice, &repo.work);
            repo.git(&["add", "-A"]);
            repo.git(&["commit", "-q", "--allow-empty", "-m", side]);
        };
        repo.git(&["switch", "-q", "-c", FEATURE]);
        (0..3).for_each(|_| commit("theirs"));
        repo.git(&["switch", "-q", "main"]);
        (0..3).for_each(|_| commit("ours"));
        // It leaves the conflict and no merge that is under way.
        run_in(&repo.work, &["merge", "-q", "--squash", FEATURE]);
        let listed = repo.git(&["diff", "--name-only", "-z", "--diff-filter=U", "--"]);
        let files: Vec<String> = listed.split_terminator('\0').map(str::to_string).collect();
        let told = require_nothing_unfinished(&repo.work);
        if files.is_empty() {
            assert_eq!(told, Ok(()), "folder {seed}");
        } else {
            in_conflict += 1;
            let why = BranchRefusal::Unsettled { files };
            assert_eq!(told, Err(why.into()), "folder {seed}");
        }
    }
    println!("{in_conflict} were in conflict");
    assert!(in_conflict > 0);
}

/// Two loops of `git status`, each of which takes the index for a moment, beside 60 switches there and
/// back. The person's texts are on the disk or in a stash after each.
#[test]
#[ignore = "it takes minutes"]
fn no_edit_is_lost_beside_loops_of_git_status() {
    use std::sync::atomic::{AtomicBool, Ordering};
    let mut answers = std::collections::BTreeMap::new();
    for run in 0..60 {
        let repo = with_edits("switch-loops");
        let changes = || match run % 2 {
            0 => ChangesGo::Bring,
            _ => ChangesGo::Stash,
        };
        let is_over = AtomicBool::new(false);
        let went = std::thread::scope(|scope| {
            for _ in 0..2 {
                scope.spawn(|| {
                    while !is_over.load(Ordering::Relaxed) {
                        run_in(&repo.work, &["status", "--short"]);
                    }
                });
            }
            let went = [FEATURE, "main"].map(|to| repo.switch(to, changes()));
            is_over.store(true, Ordering::Relaxed);
            went
        });
        let texts = repo.texts();
        for mine in ["mine\n", "new\n"] {
            assert!(texts.contains(mine.as_bytes()), "{run}: {mine:?} {went:?}");
        }
        for went in went {
            let word = format!("{went:?}");
            let word = word.split([' ', '{']).next().unwrap().to_string();
            *answers.entry(word).or_insert(0) += 1;
        }
    }
    eprintln!("120 switches: {answers:?}");
}
