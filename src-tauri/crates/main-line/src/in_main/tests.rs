use std::io::Write as _;
use std::path::Path;
use std::process::{Command, Stdio};

use super::*;

struct Shop(tempfile::TempDir);

impl Shop {
    /// A branch `topic` that changed line 5 of a file with 40, and main where it began.
    fn new() -> Self {
        let shop = Self(tempfile::tempdir().unwrap());
        test_git_settings::repository(shop.folder(), &test_git_settings::TESTER);
        shop.write(&[]);
        shop.git(&["branch", "-M", "main"]);
        shop.git(&["switch", "-qc", "topic"]);
        shop.write(&[(5, "five")]);
        shop.git(&["switch", "-q", "main"]);
        shop
    }

    fn folder(&self) -> &Path {
        self.0.path()
    }

    fn git(&self, args: &[&str]) -> String {
        let question = Question {
            args,
            stdin: None,
            variables: &[],
        };
        let printed = self.asked(&question);
        printed
            .unwrap_or_else(|| panic!("git {args:?}"))
            .trim()
            .to_string()
    }

    fn asked(&self, question: &Question<'_>) -> Option<String> {
        let mut git = Command::new("git")
            .arg("--literal-pathspecs")
            .args(question.args)
            .envs(question.variables.iter().cloned())
            .current_dir(self.folder())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let stdin = git.stdin.take().unwrap();
        { stdin }
            .write_all(question.stdin.unwrap_or_default())
            .unwrap();
        let output = git.wait_with_output().unwrap();
        let printed = String::from_utf8_lossy(&output.stdout).into_owned();
        output.status.success().then_some(printed)
    }

    /// A commit of the file with these of its lines changed.
    fn write(&self, changed: &[(usize, &str)]) {
        let line = |number: usize| {
            let own = changed.iter().find(|(at, _)| *at == number);
            own.map_or_else(|| number.to_string(), |(_, text)| (*text).to_string())
        };
        let text: Vec<String> = (1..=40).map(line).collect();
        std::fs::write(self.folder().join("a"), text.join("\n")).unwrap();
        self.git(&["add", "a"]);
        self.git(&["commit", "-qm", "a"]);
    }

    fn squash(&self) -> String {
        self.git(&["merge", "-q", "--squash", "topic"]);
        self.git(&["commit", "-qm", "squash"]);
        self.git(&["rev-parse", "HEAD"])
    }

    fn told(&self) -> InMain {
        self.told_by(|question| self.asked(question))
    }

    fn told_by(&self, ask: impl Fn(&Question<'_>) -> Option<String>) -> InMain {
        let ask = |question: &Question<'_>| Ok::<_, ()>(ask(question));
        let objects = self.folder().join(".git/objects");
        in_main(&ask, &objects, &["main".to_string()], &[], "topic").unwrap()
    }
}

fn commit_of(told: InMain) -> String {
    match told {
        InMain::AsOtherCommits(of_main) => of_main.commit,
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_squash_is_found_after_main_changed_the_same_file_again() {
    let shop = Shop::new();
    assert_eq!(shop.told(), InMain::NotSeen, "before it landed");
    shop.write(&[(30, "thirty")]);
    assert_eq!(shop.told(), InMain::NotSeen, "beside a main that moved");
    let squash = shop.squash();
    assert_eq!(commit_of(shop.told()), squash);
    shop.write(&[(5, "five"), (30, "again")]);
    assert_eq!(commit_of(shop.told()), squash, "another line of it changed");
    shop.write(&[(5, "FIVE"), (30, "again")]);
    assert_eq!(commit_of(shop.told()), squash, "its own line changed");
}

/// No file of Windows can have such a name.
#[cfg(unix)]
#[test]
fn a_name_that_reads_as_a_pattern_is_the_name_of_one_file() {
    tempfile::allow_names_windows_cannot_have();
    let shop = Shop::new();
    shop.git(&["switch", "-q", "topic"]);
    shop.git(&["mv", "a", ":(top)[a]*"]);
    shop.git(&["commit", "-qm", "named"]);
    shop.git(&["switch", "-q", "main"]);
    let squash = shop.squash();
    assert_eq!(commit_of(shop.told()), squash);
}

#[test]
fn work_that_main_changed_otherwise_is_not_seen_in_it() {
    let shop = Shop::new();
    shop.write(&[(5, "cinq")]);
    shop.write(&[(5, "cinq"), (30, "thirty")]);
    assert_eq!(shop.told(), InMain::NotSeen);
}

/// The commit before the merge that brought it had it not either.
#[test]
fn work_that_takes_back_what_was_merged_is_not_in_main_until_it_lands() {
    let shop = Shop::new();
    shop.write(&[(30, "thirty")]);
    shop.git(&["merge", "-q", "--no-ff", "--no-edit", "topic"]);
    shop.git(&["switch", "-q", "topic"]);
    shop.write(&[]);
    shop.git(&["switch", "-q", "main"]);
    assert_eq!(shop.told(), InMain::NotSeen);
    let squash = shop.squash();
    assert_eq!(commit_of(shop.told()), squash);
}

/// `true` keeps main's side of such a file and calls that a merge.
#[test]
fn a_merge_program_that_only_says_yes_brings_no_work() {
    let shop = Shop::new();
    shop.git(&["config", "merge.ours.driver", "true"]);
    std::fs::write(shop.folder().join(".gitattributes"), "a merge=ours\n").unwrap();
    shop.git(&["add", ".gitattributes"]);
    shop.write(&[(30, "thirty")]);
    assert_eq!(shop.told(), InMain::NotSeen);
}

/// Git takes the sign off the end of a line it reads.
#[cfg(unix)]
#[test]
fn a_name_that_ends_in_a_carriage_return_is_found() {
    tempfile::allow_names_windows_cannot_have();
    let shop = Shop::new();
    shop.git(&["switch", "-qC", "topic", "main"]);
    std::fs::write(shop.folder().join("a\r"), "text").unwrap();
    shop.git(&["add", "a\r"]);
    shop.git(&["commit", "-qm", "named"]);
    shop.git(&["switch", "-q", "main"]);
    let squash = shop.squash();
    assert_eq!(commit_of(shop.told()), squash);
}

/// The merge stops, and what it leaves on the way is main's own tree.
#[test]
fn a_file_the_branch_deleted_and_main_renamed_is_no_landing() {
    let shop = Shop::new();
    shop.git(&["switch", "-qc", "gone", "main"]);
    shop.git(&["rm", "-q", "a"]);
    shop.git(&["commit", "-qm", "gone"]);
    shop.git(&["branch", "-M", "gone", "topic"]);
    shop.git(&["switch", "-q", "main"]);
    shop.git(&["mv", "a", "b"]);
    shop.git(&["commit", "-qm", "renamed"]);
    assert_eq!(shop.told(), InMain::NotSeen);
}

#[test]
fn a_merge_is_told_by_the_commit_that_brought_it() {
    let shop = Shop::new();
    shop.write(&[(30, "thirty")]);
    shop.git(&["merge", "-q", "--no-ff", "--no-edit", "topic"]);
    let merge = shop.git(&["rev-parse", "HEAD"]);
    shop.write(&[(5, "FIVE")]);
    let InMain::Merged(brought) = shop.told() else {
        panic!("{:?}", shop.told());
    };
    assert_eq!(brought.commit, merge);
}

#[test]
fn no_more_than_the_newest_commits_of_the_same_files_are_looked_at() {
    let shop = Shop::new();
    let squash = shop.squash();
    for turn in 1..LANDINGS_LOOKED_AT {
        shop.write(&[(5, "five"), (30, &turn.to_string())]);
    }
    assert_eq!(commit_of(shop.told()), squash);
    shop.write(&[(5, "five"), (30, "one more")]);
    let later = commit_of(shop.told());
    assert_ne!(later, squash, "a later one has the work still");
    shop.write(&[(5, "FIVE")]);
    for turn in 0..LANDINGS_LOOKED_AT {
        shop.write(&[(5, "FIVE"), (30, &turn.to_string())]);
    }
    assert_eq!(shop.told(), InMain::NotSeen);
}

#[test]
fn an_old_git_tells_what_it_can_and_never_that_the_work_is_missing() {
    let shop = Shop::new();
    let old = |question: &Question<'_>| {
        let is_known = question.args.first() != Some(&"merge-tree");
        is_known.then(|| shop.asked(question)).flatten()
    };
    let squash = shop.squash();
    assert_eq!(commit_of(shop.told_by(old)), squash);
    shop.write(&[(5, "FIVE")]);
    assert_eq!(shop.told_by(old), InMain::NotKnown);
}

#[test]
fn a_conflict_among_the_trials_does_not_shift_the_others() {
    let printed = "1\0t1\0\x000\0t2\0a\0b\0\x001\0t3\0\0";
    let clean = |tree: &str| Some(tree.to_string());
    assert_eq!(trees_of(printed), [clean("t1"), None, clean("t3")]);
}
