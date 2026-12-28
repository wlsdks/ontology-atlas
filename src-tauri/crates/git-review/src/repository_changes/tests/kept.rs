//! The lines of uncommitted files over the index the app keeps: the same as over the repository's own,
//! and no line of a withheld file, whatever moved since the call before.

use std::os::unix::fs::symlink;
use std::time::Duration;

use shown_changes::test_support::random_folder::{
    Dice, changes_of, left_uncommitted, seeds, shared,
};

use super::*;

/// No key names it, so only withholding the file keeps it out.
const SECRET: &str = "It is hunter2.\nPORT=1\nHOST=a\n";

struct Asked {
    planted: Planted,
    _cache: test_folder::TestFolder,
    kept: PageIndexes,
}

impl Asked {
    fn of(planted: Planted) -> Self {
        let cache = test_folder::TestFolder::new("lines-kept");
        let kept = PageIndexes::inside(&cache);
        Self {
            planted,
            _cache: cache,
            kept,
        }
    }

    /// Of every changed file, over `indexes`.
    fn lines(&self, indexes: &PageIndexes) -> Vec<Value> {
        let listed = self.planted.changes();
        // One that no change has is asked for as well.
        let names: Vec<_> = paths(&listed).into_iter().chain(["none.md"]).collect();
        let open: Vec<String> = names.iter().map(|name| (*name).to_string()).collect();
        let answers = names.chunks(MAX_FILES_ASKED).map(|names| {
            let files = names.iter().map(|path| FileAsked {
                path: (*path).to_string(),
            });
            json!(file_lines(&self.planted.vault(), None, files.collect(), &open, indexes).unwrap())
        });
        answers.collect()
    }

    #[track_caller]
    fn are_the_same_with_no_secret(&self, after: &str) {
        self.are_the_same(after);
        let sent = json!(self.lines(&self.kept)).to_string();
        assert!(!sent.contains("hunter2"), "after {after}: {sent}");
    }

    /// Twice over the kept one: made anew, and as it was left.
    #[track_caller]
    fn are_the_same(&self, after: &str) {
        let own = self.lines(&PageIndexes::default());
        for _ in 0..2 {
            let kept = self.lines(&self.kept);
            assert_eq!(kept, own, "after {after}");
        }
    }
}

#[test]
fn each_call_lists_the_repository_once_and_never_over_its_own_index() {
    let planted = Planted::new("lines-asked", &[("a.md", "a\n")]);
    planted.write("a.md", "edited\n");
    planted.write("b.md", "new\n");
    let asked = Asked::of(planted);
    let listens = test_folder::TestFolder::new("lines-listening");
    let (told, path) = (listens.join("told"), std::env::var("PATH").unwrap());
    let body = format!(
        "PATH='{path}'\necho \"${{GIT_INDEX_FILE:-own}} $*\" >> '{}'\nexec git \"$@\"",
        told.display()
    );
    test_git_settings::write_stand_in(&listens.join("git"), &body);
    for call in 1..=3 {
        fs::write(&told, "").unwrap();
        let git = git_calls::test_git::stand_in::install(&listens, Duration::from_mins(1));
        let one = vec![FileAsked {
            path: "a.md".into(),
        }];
        let lines = file_lines(&asked.planted.vault(), None, one, &[], &asked.kept).unwrap();
        drop(git);
        assert_eq!(json!(lines)[0]["changed"], 2);
        let told = fs::read_to_string(&told).unwrap();
        let listings: Vec<_> = told.lines().filter(|it| it.contains(" status ")).collect();
        assert_eq!(listings.len(), 1, "call {call}: {told}");
        assert!(!listings[0].starts_with("own "), "call {call}: {told}");
    }
}

/// Nothing a call before found out about a secret file is believed at the next.
#[test]
fn what_became_secret_since_the_last_call_is_withheld() {
    type Step = (&'static str, fn(&Planted));
    let steps: [Step; 10] = [
        ("an edit of a secret file", |it| {
            it.write(".env", format!("{SECRET}MORE=hunter2\n"));
        }),
        ("its text as it was", |it| it.write(".env", SECRET)),
        ("a secret file moved to a plain name", |it| {
            fs::rename(it.work.join(".env"), it.work.join("notes.md")).unwrap();
        }),
        ("the same, staged", |it| {
            it.git(&["add", "-A"]);
        }),
        ("the moved one, renamed again", |it| {
            fs::rename(it.work.join("notes.md"), it.work.join("문서.md")).unwrap();
        }),
        (
            "the secret text written over a file of the same length",
            |it| {
                it.write("same.md", SECRET);
            },
        ),
        ("a plain file that takes a secret name", |it| {
            it.write("plain.md", SECRET);
            fs::rename(it.work.join("plain.md"), it.work.join("id_rsa")).unwrap();
        }),
        ("a link to a secret file", |it| {
            symlink("id_rsa", it.work.join("link.md")).unwrap();
        }),
        ("a rule that ignored one is gone", |it| {
            it.write(".gitignore", "");
        }),
        ("a commit", |it| {
            it.commit_all("later");
        }),
    ];
    let same = "x".repeat(SECRET.len());
    let files = [
        (".gitignore", "*.pem\n"),
        (".env", SECRET),
        ("plain.md", "plain\n"),
        ("same.md", &same),
    ];
    let asked = Asked::of(Planted::new("lines-secret", &files));
    asked.planted.write("left.pem", SECRET);
    asked.planted.write("a.md", "new\n");
    asked.are_the_same_with_no_secret("nothing");
    for (step, take) in steps {
        take(&asked.planted);
        asked.are_the_same_with_no_secret(step);
    }
}

/// By hand, over many: `ATLAS_FOLDERS=1000 cargo test -p git-review tests::kept`.
#[test]
fn folders_put_together_by_chance_have_the_same_lines() {
    let mut files = 0;
    for seed in seeds(3) {
        let mut dice = Dice::of(seed);
        let shared = shared();
        let mut first: Vec<_> = shared.iter().map(|(name, text)| (*name, &**text)).collect();
        first.push((".env", SECRET));
        let asked = Asked::of(Planted::new("lines-by-chance", &first));
        for step in 0..6 {
            let (top, git) = (&asked.planted.work, |args: &[&str]| {
                asked.planted.git(args);
            });
            left_uncommitted(&mut dice, top, git);
            let secret = [".env", "a.md", "옮긴 것.md"].map(|name| top.join(name));
            match dice.roll(6) {
                0 => changes_of("more", &mut dice, top),
                1 => git(&["add", "-A"]),
                2 if secret[0].exists() => {
                    let to = dice.one_of(&[1, 2]);
                    fs::rename(&secret[0], &secret[to]).unwrap();
                }
                3 => asked
                    .planted
                    .write(".gitignore", dice.one_of(&["", "새*\n", ".env\n"])),
                4 => {
                    git(&["add", "-A"]);
                    git(&["commit", "-q", "--allow-empty", "-m", "more"]);
                }
                _ => {}
            }
            asked.are_the_same(&format!("step {step} of folder {seed}"));
            files += asked
                .lines(&asked.kept)
                .iter()
                .flat_map(|it| it.as_array().unwrap())
                .count();
        }
    }
    println!("the lines of {files} files");
}
