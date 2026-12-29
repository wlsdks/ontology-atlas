//! What Git left as it was is read from the changed files alone.

use shown_changes::test_support::random_folder::{
    Dice, changes_of, left_uncommitted, seeds, shared,
};

use super::*;

/// Reading every folder for new files is most of the wait in a large repository, and a new file is
/// never one that Git did not write.
#[cfg(unix)]
#[test]
fn no_folder_is_read_for_new_files_after_git_went_there() {
    let repo = Planted::new("not-written-asked", &[(NOTE, "one\n"), ("b.md", "b\n")]);
    repo.branch_with(FEATURE, &[("b.md", "theirs\n")]);
    repo.write(NOTE, "mine\n");
    repo.write("새 것.md", "new\n");
    let (went, asked) = repo.asked(|| repo.switch(FEATURE, ChangesGo::Bring));
    assert_eq!(went, switched(FEATURE));
    let switch = asked.iter().position(|it| it.contains(" switch "));
    let (before, after) = asked.split_at(switch.expect("Git switches"));
    let reads = |asked: &[String], word: &str| asked.iter().filter(|it| it.contains(word)).count();
    assert!(reads(before, " --others ") > 0, "{before:#?}");
    assert_eq!(reads(after, " --others "), 0, "{after:#?}");
    assert_eq!(reads(after, " diff "), 1, "{after:#?}");
}

/// By hand, over many: `ATLAS_FOLDERS=1000 cargo test -p branch-acts not_written`.
#[test]
fn it_is_told_as_by_a_look_at_everything() {
    let (mut gone_to, mut told) = (0, 0);
    for seed in seeds(24) {
        let mut dice = Dice::of(seed);
        let shared = shared();
        let files: Vec<_> = shared.iter().map(|(name, text)| (*name, &**text)).collect();
        let repo = Planted::new("not-written-by-chance", &files);
        repo.git(&["switch", "-q", "-c", FEATURE]);
        changes_of("theirs", &mut dice, &repo.work);
        repo.git(&["add", "-A"]);
        repo.git(&["commit", "-q", "-m", "theirs"]);
        repo.git(&["switch", "-q", "main"]);
        left_uncommitted(&mut dice, &repo.work, |args| {
            repo.git(args);
        });
        let before = || Uncommitted::read(&repo.work);
        let (known, given) = (before().unwrap(), before());
        if !run_in(&repo.work, &["switch", "-q", FEATURE])
            .status
            .success()
        {
            continue;
        }
        gone_to += 1;
        // As where Git could not write a file, and as another program writes meanwhile.
        left_uncommitted(&mut dice, &repo.work, |args| {
            repo.git(args);
        });
        let mut all = Uncommitted::read(&repo.work).unwrap().changed;
        all.retain(|name| !known.changed.contains(name));
        told += usize::from(!all.is_empty());
        assert_eq!(not_written(&repo.work, given), Some(all), "folder {seed}");
    }
    println!("went to {gone_to}, and {told} had files that were not written");
    assert!(told > 0);
}
