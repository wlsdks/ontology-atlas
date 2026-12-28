//! The same Pull, once by Atlas and once by the plain Git, over folders put together by chance.

use std::collections::BTreeMap;
use std::process::Output;

use shown_changes::test_support::random_folder::{
    Dice, changes_of, left_uncommitted, seeds, shared, texts_below,
};

use super::*;

const SETTINGS: [Option<(&str, &str)>; 6] = [
    None,
    None,
    Some(("pull.ff", "false")),
    Some(("merge.ff", "false")),
    Some(("branch.main.mergeOptions", "--no-ff")),
    Some(("branch.main.mergeOptions", "--autostash")),
];

/// One folder with what is uncommitted there, and the texts that are on its disk alone.
fn put_together(seed: u64) -> (Pair, Vec<String>) {
    let mut dice = Dice::of(seed);
    let shared = shared();
    let files: Vec<_> = shared.iter().map(|(name, text)| (*name, &**text)).collect();
    let pair = Pair::new("by-chance", &files);
    pair.arrives(|other| changes_of("theirs", &mut dice, other));
    if dice.roll(3) > 0 {
        changes_of("ours", &mut dice, pair.here());
        pair.scratch.git(&["add", "-A"]);
        pair.scratch.git(&["commit", "-q", "-m", "ours"]);
    }
    if let Some((key, value)) = dice.one_of(&SETTINGS) {
        pair.scratch.git(&["config", key, value]);
    }
    let mine = left_uncommitted(&mut dice, pair.here(), |args| {
        pair.scratch.git(args);
    });
    (pair, mine)
}

fn plain(pair: &Pair, args: &[&str]) -> Output {
    let mut git = Command::new("git");
    git.args(args).current_dir(pair.here()).output().unwrap()
}

/// Whether `text` is in a file, in a stash or in a file that `answer` names. While a merge is open at a
/// conflict it may also be where Git set it aside, from where it returns as that merge ends.
fn is_there(pair: &Pair, text: &str, answer: &Value) -> bool {
    let mut texts = Vec::new();
    texts_below(pair.here(), &mut texts);
    let kept = answer["kept"].as_array().into_iter().flatten();
    texts.extend(kept.map(|it| fs::read_to_string(it["heldBy"].as_str().unwrap()).unwrap()));
    let mut stashes = pair.scratch.git(&["stash", "list", "--format=%H"]);
    let git_dir = pair.here().join(".git");
    if git_dir.join("MERGE_HEAD").exists() && git_dir.join("MERGE_AUTOSTASH").exists() {
        stashes.push_str("\nMERGE_AUTOSTASH");
    }
    for stash in stashes.lines().filter(|it| !it.is_empty()) {
        for name in pair
            .scratch
            .git(&["ls-tree", "-r", "-z", "--name-only", stash])
            .split('\0')
        {
            let text = plain(pair, &["show", &format!("{stash}:{name}")]).stdout;
            texts.push(String::from_utf8_lossy(&text).into_owned());
        }
    }
    texts.iter().any(|it| it.contains(text.trim_end()))
}

/// Atlas stops where Git goes on only for a file that no commit holds. By hand, over many:
/// `ATLAS_FOLDERS=1000 cargo test -p git-review as_plain_git`.
#[test]
fn a_pull_goes_well_where_the_plain_git_has_one_go_well() {
    let mut answers = BTreeMap::new();
    for seed in seeds(24) {
        let (by_atlas, mine) = put_together(seed);
        let (by_git, _) = put_together(seed);
        let answer = by_atlas.pull();
        let git = plain(&by_git, &["pull", "-q", "--no-rebase", "--no-edit"]);
        let said = String::from_utf8_lossy(&git.stderr).into_owned();
        let of_both = format!(
            "folder {seed}: Atlas {answer:?}, Git {:?} {said}",
            git.status
        );
        let (told, how) = match answer {
            Ok(answer) if answer["ok"] == true => (answer, "went well"),
            Ok(answer) if answer["inWay"].is_array() => (answer, "in the way"),
            Ok(answer) if answer["changed"].is_array() => (answer, "changed"),
            Ok(answer) => (answer, "failed"),
            Err(error) => (json!({ "failed": error }), "failed"),
        };
        match how {
            "went well" => {
                assert!(git.status.success(), "{of_both}");
                let files = |pair: &Pair| {
                    let (_, staged, files) = pair.state();
                    let from_here = |(path, text): (PathBuf, Vec<u8>)| {
                        (path.strip_prefix(pair.here()).unwrap().to_path_buf(), text)
                    };
                    (staged, files.into_iter().map(from_here).collect::<Vec<_>>())
                };
                assert_eq!(files(&by_atlas), files(&by_git), "{of_both}");
            }
            "in the way" => {}
            _ => assert!(!git.status.success(), "{of_both}"),
        }
        for text in &mine {
            assert!(is_there(&by_atlas, text, &told), "{text}, {of_both}");
        }
        *answers.entry((how, git.status.success())).or_insert(0) += 1;
    }
    println!("how a pull ended, and whether the plain Git's went well: {answers:?}");
}
