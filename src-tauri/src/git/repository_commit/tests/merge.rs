//! A merge that Git stopped, finished through [`commit_stopped_merge`].

use super::hooks::wait_for;
use super::stopped::without_own_settings;
use super::*;
use crate::git::repository_commit::merge::commit_stopped_merge;
use crate::git::repository_files::look_at;

/// The files that were in conflict, each settled in its own way.
pub(super) const SETTLED: [&str; 3] = ["edited.txt", "gone.txt", "ours.txt"];

/// `side` was merged into `main` and stopped. `edited.txt` was settled in an editor and is not
/// staged, `gone.txt` was deleted as `side` has it, and `ours.txt` is as `main` has it. The merge
/// brought `brought.txt`, and since the stop the person staged `mine.txt` and changed `loose.txt`.
pub(super) fn settled_merge(label: &str) -> Planted {
    let planted = Planted::unborn(label);
    planted.set_a_name();
    let write = |files: &[&str], text: &str| {
        for file in files {
            planted.write(file, format!("{file}\n{text}\nend\n"));
        }
    };
    write(&SETTLED, "two");
    write(&["loose.txt", "mine.txt"], "two");
    planted.commit_all("common");
    planted.git(&["switch", "-qc", "side"]);
    write(&["edited.txt", "ours.txt", "brought.txt"], "theirs");
    planted.remove("gone.txt");
    planted.commit_all("theirs");
    planted.git(&["switch", "-q", "main"]);
    write(&SETTLED, "ours");
    planted.commit_all("ours");
    assert!(!planted.tries(&["merge", "side"]));
    write(&["edited.txt"], "both");
    planted.git(&["rm", "-q", "gone.txt"]);
    planted.git(&["checkout", "-q", "--ours", "ours.txt"]);
    planted.git(&["add", "ours.txt"]);
    write(&["mine.txt", "loose.txt"], "mine");
    planted.git(&["add", "mine.txt"]);
    planted.write("later.txt", "later\n");
    planted.git(&["add", "-N", "later.txt"]);
    planted
}

/// What a merge that was not finished must leave alone, the files on disk included.
#[derive(Debug, PartialEq)]
struct Stopped {
    records: Records,
    merge: Vec<String>,
    texts: Vec<String>,
}

impl Planted {
    fn stopped(&self) -> Stopped {
        let read = |name: &str| fs::read_to_string(self.work.join(name)).unwrap_or_default();
        Stopped {
            records: self.records(),
            merge: [".git/MERGE_HEAD", ".git/MERGE_MSG"].map(read).to_vec(),
            texts: ["edited.txt", "ours.txt", "mine.txt", "loose.txt"]
                .map(read)
                .to_vec(),
        }
    }

    /// Finishes the merge with [`SETTLED`], after `changed` said which are not as they were shown.
    fn finish_when(&self, changed: impl FnOnce() -> Result<Vec<String>, String>) -> Value {
        let repo_root = crate::verbatim::canonicalize(&self.work).unwrap();
        let answer = commit_stopped_merge(&repo_root, None, &SETTLED, changed);
        serde_json::to_value(answer.unwrap()).unwrap()
    }

    fn finish(&self) -> Value {
        self.finish_when(|| Ok(Vec::new()))
    }

    /// `finish` leaves the merge stopped as it was and answers `expected`.
    #[track_caller]
    fn stays_stopped(&self, expected: &Value, finish: impl FnOnce() -> Value) {
        let before = self.stopped();
        assert_eq!(finish(), *expected);
        assert_eq!(self.stopped(), before);
    }

    fn parents(&self) -> String {
        self.git(&["log", "-1", "--format=%P"])
    }
}

/// The merge is one commit of both branches, and what the person had not staged is as it was.
#[track_caller]
fn assert_finished(planted: &Planted, answer: &Value, also: &Value) {
    assert_eq!(answer["state"], "committed", "{answer}");
    assert_eq!(answer["alsoHeld"], *also);
    assert_eq!(answer["hash"], json!(planted.git(&["rev-parse", "HEAD"])));
    let both = planted.git(&["rev-parse", "main~1", "side"]);
    assert_eq!(planted.parents(), both.replace('\n', " "));
    let held = planted.git(&["diff", "--name-status", "--no-renames", "HEAD~1", "HEAD"]);
    let held: Vec<String> = held.lines().map(|line| line.replace('\t', " ")).collect();
    let mut expected = vec!["A brought.txt", "M edited.txt", "D gone.txt", "M mine.txt"];
    let added = |path: &Value| path["path"].as_str().map(|path| format!("A {path}"));
    let added: Vec<String> = also.as_array().unwrap().iter().filter_map(added).collect();
    let is_new = |line: &&String| *line != "A edited.txt";
    expected.extend(added.iter().filter(is_new).map(String::as_str));
    expected.sort_unstable_by_key(|line| line[2..].to_string());
    assert_eq!(held, expected);
    assert_eq!(answer["files"], json!(expected.len()));
    assert_eq!(planted.status(), [" A later.txt", " M loose.txt"]);
    assert_eq!(planted.locks(), [""; 0]);
    assert!(!planted.work.join(".git/MERGE_HEAD").exists());
}

#[test]
fn a_settled_merge_is_one_commit_of_two_parents() {
    let planted = settled_merge("merge-finished");
    let answer = planted.finish();
    assert_finished(&planted, &answer, &json!([]));
    assert_eq!(answer["stopped"], false);
    assert_eq!(
        planted.git(&["show", "HEAD:edited.txt"]),
        "edited.txt\nboth\nend"
    );
    assert_eq!(
        planted.git(&["show", "HEAD:ours.txt"]),
        "ours.txt\nours\nend"
    );
    // Without the comments that name the files in conflict.
    let message = planted.git(&["log", "-1", "--format=%B"]);
    assert_eq!(message, "Merge branch 'side'");
}

#[test]
fn a_merge_takes_the_message_it_is_given() {
    let planted = settled_merge("merge-message");
    let repo_root = crate::verbatim::canonicalize(&planted.work).unwrap();
    let finish = |subject: &str| {
        let message = Some((subject, Some("# Why.\n")));
        let answer = commit_stopped_merge(&repo_root, message, &SETTLED, || Ok(Vec::new()));
        serde_json::to_value(answer.unwrap()).unwrap()
    };
    planted.stays_stopped(&json!({ "state": "noSubject" }), || finish(" \n"));
    assert_finished(&planted, &finish(" Bring in side "), &json!([]));
    let message = planted.git(&["log", "-1", "--format=%B"]);
    assert_eq!(message, "Bring in side\n\n# Why.");
}

#[test]
fn a_file_no_longer_as_it_was_shown_keeps_the_merge_stopped() {
    let planted = settled_merge("merge-changed");
    let listing = Listing::read(&planted.work).unwrap();
    let shown = |file: &&_| look_at(&planted.work, file, 0).stamp;
    let edited = listing.files.iter().find(|file| file.path == "edited.txt");
    let edited = edited.unwrap();
    let before = shown(&edited);
    let changed = || {
        let is_shown = shown(&edited) == before;
        Ok([edited.path.clone()]
            .into_iter()
            .filter(|_| !is_shown)
            .collect())
    };
    planted.write("edited.txt", "written after it was shown\n");
    let expected = json!({ "state": "changed", "paths": ["edited.txt"] });
    planted.stays_stopped(&expected, || planted.finish_when(changed));
    planted.write("edited.txt", "edited.txt\nboth\nend\n");
    assert_finished(&planted, &planted.finish_when(changed), &json!([]));
}

/// The look at the stamps comes after the content was read, so what is written later is found.
#[test]
fn a_write_after_the_last_look_is_named() {
    let planted = settled_merge("merge-written");
    let answer = planted.finish_when(|| {
        planted.write("edited.txt", "too late\n");
        Ok(Vec::new())
    });
    let also = json!([{ "path": "edited.txt", "oldPath": null }]);
    assert_eq!(answer["alsoHeld"], also, "{answer}");
    assert_eq!(planted.git(&["show", "HEAD:edited.txt"]), "too late");
}

#[test]
fn a_hook_that_refuses_leaves_the_merge_stopped_as_it_was() {
    let planted = settled_merge("merge-refused");
    for hook in ["pre-commit", "commit-msg"] {
        planted.hook(hook, "echo 'say why' >&2; exit 1");
        let refused =
            json!({ "state": "refused", "by": "hook", "output": ["say why"], "stillStaged": [] });
        planted.stays_stopped(&refused, || planted.finish());
        planted.hook(hook, "exit 0");
    }
    assert_finished(&planted, &planted.finish(), &json!([]));
}

#[test]
fn a_merge_that_cannot_be_signed_named_or_written_stays_stopped() {
    let planted = settled_merge("merge-no-name");
    planted.git(&["config", "--unset", "user.email"]);
    let nobody = json!({ "state": "noIdentity" });
    planted.stays_stopped(&nobody, || without_own_settings(|| planted.finish()));
    planted.set_a_name();

    planted.git(&["config", "commit.gpgsign", "true"]);
    planted.git(&["config", "gpg.format", "ssh"]);
    planted.git(&["config", "user.signingkey", "/no/such/key"]);
    let before = planted.stopped();
    let answer = planted.finish();
    assert_eq!(answer["by"], "signing", "{answer}");
    assert_eq!(planted.stopped(), before);
    planted.git(&["config", "commit.gpgsign", "false"]);

    let prepared = fs::read_to_string(planted.work.join(".git/MERGE_MSG")).unwrap();
    planted.write(".git/MERGE_MSG", "# nothing\n");
    let answer = planted.finish();
    assert_eq!(answer["by"], "git", "{answer}");
    planted.write(".git/MERGE_MSG", prepared);

    let lock = crate::verbatim::canonicalize(&planted.work)
        .unwrap()
        .join(".git/index.lock");
    planted.write(".git/index.lock", "");
    let locked = json!({ "state": "locked", "file": lock, "stillStaged": [] });
    planted.stays_stopped(&locked, || planted.finish());
    fs::remove_file(lock).unwrap();
    assert_finished(&planted, &planted.finish(), &json!([]));
}

fn finish_and_stop(planted: &Planted) -> Value {
    let (ready, vault) = (planted.work.join(".git/hook-pid"), planted.vault());
    std::thread::scope(|scope| {
        scope.spawn(|| {
            wait_for(&ready);
            assert_eq!(git_commit_stop(vault), Ok(true));
        });
        planted.finish()
    })
}

#[test]
fn a_merge_stopped_in_a_hook_is_not_finished_or_says_that_it_is() {
    let planted = settled_merge("merge-stop-pressed");
    planted.hook("pre-commit", "echo $$ > .git/hook-pid; exec sleep 600");
    let stopped = json!({ "state": "stopped", "stillStaged": [] });
    planted.stays_stopped(&stopped, || finish_and_stop(&planted));

    planted.hook("pre-commit", "exit 0");
    planted.remove(".git/hook-pid");
    planted.hook("post-commit", "echo $$ > .git/hook-pid; exec sleep 600");
    let answer = finish_and_stop(&planted);
    assert_finished(&planted, &answer, &json!([]));
    assert_eq!(answer["stopped"], true);
}

#[test]
fn a_hook_that_adds_or_edits_a_file_is_named() {
    let planted = settled_merge("merge-hook-adds");
    planted.hook("pre-commit", "echo hook > hook.txt; git add hook.txt");
    let also = json!([{ "path": "hook.txt", "oldPath": null }]);
    assert_finished(&planted, &planted.finish(), &also);

    let planted = settled_merge("merge-hook-edits");
    planted.hook("pre-commit", "echo hook >> edited.txt; git add edited.txt");
    let also = json!([{ "path": "edited.txt", "oldPath": null }]);
    assert_finished(&planted, &planted.finish(), &also);
}

#[test]
fn a_lock_that_stays_names_what_is_still_staged() {
    let planted = settled_merge("merge-lock-stays");
    let take = "(while [ -e .git/index.lock ]; do :; done; : > .git/index.lock) >/dev/null 2>&1 </dev/null &";
    planted.hook("pre-commit", &format!("{take} exit 1"));
    let answer = planted.finish();
    assert_eq!(answer["stillStaged"], json!(["edited.txt"]), "{answer}");
    assert!(planted.work.join(".git/MERGE_HEAD").exists());
}

/// The caller judged otherwise, or another conflict came since: Git has the last word.
#[test]
fn a_conflict_that_was_not_given_keeps_the_merge_stopped() {
    let planted = settled_merge("merge-open");
    let before = planted.stopped();
    let repo_root = crate::verbatim::canonicalize(&planted.work).unwrap();
    let answer = commit_stopped_merge(&repo_root, None, &["gone.txt"], || Ok(Vec::new()));
    let answer = serde_json::to_value(answer.unwrap()).unwrap();
    assert_eq!(
        (&answer["state"], &answer["by"]),
        (&json!("refused"), &json!("git"))
    );
    assert_eq!(planted.stopped(), before);
}

/// Without a merge this would commit whatever is staged.
#[test]
fn nothing_is_committed_where_no_merge_is_stopped() {
    let planted = settled_merge("merge-aborted-elsewhere");
    planted.git(&["merge", "--quit"]);
    let none = json!({ "state": "changed", "paths": [] });
    planted.stays_stopped(&none, || planted.finish());

    let planted = Planted::unborn("merge-in-a-rebase");
    planted.two_sides("edited.txt");
    planted.tries(&["rebase", "side"]);
    let rebase = json!({ "state": "operation", "operation": "rebase" });
    planted.stays_stopped(&rebase, || planted.finish());
}

/// Git leaves out the side it was pressed on when both branches already hold it.
#[test]
fn a_merge_of_two_branches_at_once_names_them_all() {
    for has_a_commit in [true, false] {
        let label = format!("merge-of-two-{has_a_commit}");
        let planted = Planted::with_a_name(&label, &[("a.txt", "one\n")]);
        for side in ["first", "second"] {
            planted.git(&["switch", "-qc", side, "main"]);
            planted.write(&format!("{side}.txt"), "new\n");
            planted.commit_all(side);
        }
        planted.git(&["switch", "-q", "main"]);
        if has_a_commit {
            planted.write("a.txt", "two\n");
            planted.commit_all("main");
        }
        planted.git(&["merge", "-q", "--no-commit", "first", "second"]);
        let sides = planted.git(&["rev-parse", "main", "first", "second"]);
        let from = usize::from(!has_a_commit);
        let sides: Vec<&str> = sides.lines().skip(from).collect();
        let repo_root = crate::verbatim::canonicalize(&planted.work).unwrap();
        let answer = commit_stopped_merge(&repo_root, None, &[], || Ok(Vec::new())).unwrap();
        assert_only_what_was_chosen(&planted, &serde_json::to_value(answer).unwrap(), 2);
        assert_eq!(planted.parents(), sides.join(" "));
    }
}
