//! The same merge, once by the act and once by the plain Git, over folders put together by chance.

use std::collections::BTreeMap;

use shown_changes::test_support::random_folder::{
    Dice, changes_of, left_uncommitted, seeds, shared,
};

use super::*;

const SETTINGS: [Option<(&str, &str)>; 5] = [
    None,
    None,
    Some(("merge.ff", "false")),
    Some(("merge.ff", "only")),
    Some(("branch.main.mergeOptions", "--no-ff")),
];

/// One folder with what is uncommitted there, and the texts that are on its disk alone.
fn put_together(seed: u64) -> (Planted, Vec<String>) {
    let mut dice = Dice::of(seed);
    let shared = shared();
    let files: Vec<_> = shared.iter().map(|(name, text)| (*name, &**text)).collect();
    let repo = Planted::new("merge-by-chance", &files);
    let commit = |side: &str, dice: &mut Dice| {
        changes_of(side, dice, &repo.work);
        repo.git(&["add", "-A"]);
        repo.git(&["commit", "-q", "-m", side]);
    };
    repo.git(&["switch", "-q", "-c", FEATURE]);
    commit("theirs", &mut dice);
    repo.git(&["switch", "-q", "main"]);
    if dice.roll(3) > 0 {
        commit("ours", &mut dice);
    }
    if let Some((key, value)) = dice.one_of(&SETTINGS) {
        repo.git(&["config", key, value]);
    }
    let mine = left_uncommitted(&mut dice, &repo.work, |args| {
        repo.git(args);
    });
    (repo, mine)
}

/// The act stops where Git goes on only for a file that no commit holds. By hand, over many:
/// `ATLAS_FOLDERS=1000 cargo test -p branch-acts as_plain_git`.
#[test]
fn a_merge_goes_well_where_the_plain_git_has_one_go_well() {
    let mut answers = BTreeMap::new();
    for seed in seeds(24) {
        // The last one made is the one Atlas may open.
        let (by_git, _) = put_together(seed);
        let (by_atlas, mine) = put_together(seed);
        let went = merge(&by_atlas, AtConflict::StopThere);
        let git = run_in(&by_git.work, &["merge", "-q", "--no-edit", FEATURE]);
        let is_open = run_in(&by_git.work, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]);
        let git_s = match (git.status.success(), is_open.status.success()) {
            (true, _) => "went well",
            (false, true) => "stopped",
            (false, false) => "failed",
        };
        let said = String::from_utf8_lossy(&git.stderr).into_owned();
        let of_both = format!("folder {seed}: Atlas {went:?}, Git {git_s} {said}");
        let how = match &went {
            Became::Done(BranchMerged::Merged { .. }) => "went well",
            Became::Done(BranchMerged::Stopped { .. }) => "stopped",
            Became::Done(BranchMerged::Refused {
                why: BranchRefusal::InWay { .. },
            }) => "in the way",
            _ => "failed",
        };
        match how {
            "in the way" => {}
            _ => assert_eq!(how, git_s, "{of_both}"),
        }
        if ["went well", "stopped"].contains(&how) {
            // The act merges the commit that was seen, so at a conflict Git names that.
            let seen = by_atlas.git(&["rev-parse", FEATURE]);
            let of = |repo: &Planted| {
                let mut files = repo.everything().files;
                for text in files.values_mut() {
                    let named = String::from_utf8_lossy(text)
                        .replace(&format!(">>>>>>> {seen}"), &format!(">>>>>>> {FEATURE}"));
                    *text = named.into_bytes();
                }
                (files, repo.git(&["ls-files", "-s"]))
            };
            assert_eq!(of(&by_atlas), of(&by_git), "{of_both}");
        }
        let texts = by_atlas.texts();
        for text in &mine {
            let mut texts = texts.iter().map(|it| String::from_utf8_lossy(it));
            let is_there = texts.any(|it| it.contains(text.trim_end()));
            assert!(is_there, "{text}, {of_both}");
        }
        *answers.entry((how, git_s)).or_insert(0) += 1;
    }
    println!("how a merge ended, and how the plain Git's did: {answers:?}");
}
