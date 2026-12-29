//! A merge the person pressed for runs their hooks and signs, as `git merge` does. A look and the way
//! back start none.

use std::path::{Path, PathBuf};
use std::process::Command;

use super::*;

/// Every hook a merge, a switch or a move of a branch could start; each writes its name down.
const HOOKS: [&str; 11] = [
    "applypatch-msg",
    "commit-msg",
    "fsmonitor-watchman",
    "post-checkout",
    "post-commit",
    "post-index-change",
    "post-merge",
    "pre-commit",
    "pre-merge-commit",
    "prepare-commit-msg",
    "reference-transaction",
];

pub(super) fn hook(repo: &Planted, name: &str, body: &str) {
    use std::os::unix::fs::PermissionsExt;
    let folder = repo.work.join(".git/hooks");
    fs::create_dir_all(&folder).unwrap();
    let path = folder.join(name);
    fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
}

fn hooked(label: &str) -> (Planted, PathBuf) {
    let repo = two_sides(label);
    let ran = repo.dir.join("ran");
    for name in HOOKS {
        hook(&repo, name, &format!("echo {name} >> '{}'", ran.display()));
    }
    (repo, ran)
}

fn ran(file: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_to_string(file)
        .unwrap_or_default()
        .lines()
        .map(String::from)
        .collect();
    names.sort_unstable();
    names.dedup();
    let _ = fs::remove_file(file);
    names
}

#[test]
fn a_merge_starts_the_hooks_git_starts_and_a_look_and_the_way_back_none() {
    let (repo, file) = hooked("merge-hooks");
    ran(&file);
    let start = repo.head();
    let asked = to_merge(&repo, local(FEATURE), AtConflict::Refuse);
    look(&repo.vault(), &local(FEATURE)).unwrap();
    let plan = asked.look().unwrap().unwrap();
    ran(&file);
    look(&repo.vault(), &local(FEATURE)).unwrap();
    let _ = asked.look().unwrap().unwrap();
    assert_eq!(ran(&file), Vec::<String>::new(), "a look");

    let went = asked.merge(&a_turn(), &plan, &|_| true);
    let ours = ran(&file);
    assert!(ours.contains(&"pre-merge-commit".to_string()), "{ours:?}");
    let undo = undo_of(&repo, &went);
    let undoable = undo.look().unwrap().unwrap();
    ran(&file);
    let back = undo.undo(&a_turn(), &undoable);
    assert_eq!(ran(&file), Vec::<String>::new(), "the way back");
    assert!(matches!(back, Became::Done(MergeUndone::Undone { .. })));

    assert_eq!(repo.head(), start);
    ran(&file);
    repo.git(&["merge", "-q", "--no-edit", FEATURE]);
    assert_eq!(ours, ran(&file));
}

#[test]
fn a_hook_that_refuses_leaves_the_merge_open_with_its_last_words() {
    let repo = two_sides("merge-refusing");
    hook(
        &repo,
        "pre-merge-commit",
        "echo '커밋할 수 없음' >&2; exit 1",
    );
    let went = merge(&repo, AtConflict::Refuse);
    let Became::Done(BranchMerged::Stopped { because, .. }) = went else {
        panic!("{went:?}");
    };
    let MergeStopped::NoCommit { said } = because else {
        panic!("{because:?}");
    };
    assert!(said.iter().any(|line| line == "커밋할 수 없음"), "{said:?}");
    assert_eq!(
        repo.git(&["rev-parse", "MERGE_HEAD"]),
        repo.git(&["rev-parse", FEATURE])
    );
}

const WORK: &str = "ATLAS_SIGNED_WORK";

/// The program that signs is one of the person's own settings, which a test reads only in a program of
/// its own.
#[test]
fn a_merge_is_signed_and_merged_by_the_programs_of_the_persons_own_settings() {
    let repo = clash("merge-signed");
    repo.commit(&[(".gitattributes", "b.md merge=mine\n")]);
    let signs = repo.dir.join("signs");
    let ran = repo.dir.join("merged-by");
    test_git_settings::write_stand_in(
        &signs,
        "cat > /dev/null; echo '[GNUPG:] SIG_CREATED ' >&2; echo '-----SIGNED BY A TEST-----'",
    );
    let settings = format!(
        "[user]\n\tuseConfigOnly = true\n[commit]\n\tgpgSign = true\n[gpg]\n\tprogram = \"{}\"\n\
         [merge \"mine\"]\n\tdriver = \"echo %P >> '{}' && echo merged > %A\"\n",
        signs.display(),
        ran.display()
    );
    let own = repo.dir.join("own settings");
    fs::write(&own, settings).unwrap();
    let atlas = Command::new(std::env::current_exe().unwrap())
        .args(["merging::tests::hooks::with_the_persons_own_settings"])
        .args(["--ignored", "--exact", "--nocapture"])
        .env("ATLAS_TEST_GIT_SETTINGS", &own)
        .env(WORK, &repo.work)
        .output()
        .unwrap();
    assert!(atlas.status.success(), "{atlas:?}");
    assert_eq!(repo.text("b.md"), "merged\n");
    let commit = repo.git(&["cat-file", "commit", "HEAD"]);
    assert!(commit.contains("SIGNED BY A TEST"), "{commit}");
}

#[test]
#[ignore = "another test starts it, with settings of its own"]
fn with_the_persons_own_settings() {
    let repo = Planted::at(PathBuf::from(std::env::var(WORK).unwrap()));
    let ran = repo.work.join("../merged-by");
    let undecided = named(&["b.md"]);
    let brings = looked(&repo, &local(FEATURE)).brings;
    assert!(
        matches!(&brings, MergeBrings::Merge { undecided: it, .. } if *it == undecided),
        "{brings:?}"
    );
    let conflicts = BranchRefusal::Conflicts {
        files: names(&["b.md"]),
    };
    assert_eq!(why_not(&repo, AtConflict::Refuse), conflicts);
    assert!(!ran.exists(), "a look starts no merge program");
    let went = merge(&repo, AtConflict::StopThere);
    assert!(
        matches!(went, Became::Done(BranchMerged::Merged { .. })),
        "{went:?}"
    );
}
