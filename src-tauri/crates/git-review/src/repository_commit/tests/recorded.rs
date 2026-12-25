//! The recorded answers in `tests/fixtures/git-screen/` that the page's tests are built from, made
//! by Git itself. `ATLAS_WRITE_GIT_SCREEN=1` rewrites them. As the changed files' record, one kind of
//! computer writes and compares it, and a stamp is `stamp of <path>`.

use std::path::Path;
use tauri::async_runtime::block_on;

use super::locks::{AnotherGit, LetGo};
use super::stopped::{press_and_stop, without_own_settings};
use super::*;

const HASH: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/// The changes every state is pressed from.
const CHANGED: [&str; 3] = ["src/app.ts", "src/new.ts", "docs/after.md"];

fn changed(label: &str) -> Planted {
    let text = numbered(12);
    let files = [
        ("src/app.ts", text.as_str()),
        ("docs/before.md", &numbered(20)),
        ("lib/other.ts", "one\n"),
        (".env", "TOKEN=\n"),
    ];
    let planted = Planted::with_a_name(label, &files);
    planted.write("src/app.ts", text.replace("line 3\n", "line three\n"));
    planted.write("src/new.ts", "new\n");
    planted.git(&["mv", "docs/before.md", "docs/after.md"]);
    planted.write("lib/other.ts", "two\n");
    planted
}

struct Record(Vec<Value>);

impl Record {
    /// What pressing Commit for `shown` answers, without what differs from one run to the next.
    fn add(
        &mut self,
        state: &str,
        planted: &Planted,
        shown: Vec<FileChosen>,
        press: impl FnOnce(Vec<FileChosen>) -> Value,
    ) {
        let files: Vec<Value> = shown
            .iter()
            .map(|file| {
                let stamp = format!("stamp of {}", file.path);
                json!({ "path": file.path, "oldPath": file.old_path, "stamp": stamp })
            })
            .collect();
        let mut answer = press(shown);
        if answer["hash"].is_string() {
            answer["hash"] = json!(HASH);
        }
        if let Some(file) = answer["file"].as_str() {
            let work = confined_files::verbatim::canonicalize(&planted.work).unwrap();
            answer["file"] = json!(file.replace(&*work.to_string_lossy(), "/work/shop"));
        }
        let args = args("Say what changed", Some("main"), &files);
        self.0
            .push(json!({ "state": state, "args": args, "answer": answer }));
    }

    /// The same for a press in a repository of its own, after `plant`, whose answer stands until
    /// the press has ended.
    fn state<T>(&mut self, state: &str, plant: impl FnOnce(&Planted) -> T) {
        let planted = changed(&format!("recorded-{}", self.0.len()));
        let shown = planted.shown(&CHANGED);
        let _until_answered = plant(&planted);
        self.add(state, &planted, shown, |shown| planted.press(shown));
    }
}

fn args(subject: &str, branch: Option<&str>, files: &[Value]) -> Value {
    json!({ "subject": subject, "description": null, "branch": branch, "files": files })
}

fn recorded() -> Vec<Value> {
    let outside = json!({
        "state": "outside a repository",
        "args": args("Say what changed", None, &[]),
        "answer": null,
    });
    let mut record = Record(vec![outside]);
    record.state("committed", |_| {});
    let format = "echo '// formatted' >> src/app.ts; git add src/app.ts; \
                  echo hook > docs/index.md; git add docs/index.md";
    record.state("committed with what a hook changed and added", |planted| {
        planted.hook("pre-commit", format);
    });
    record.state("committed, and another Git holds the index", |planted| {
        planted.hook("pre-commit", format);
        AnotherGit::after_the_commit(planted, LetGo::Never)
    });
    let sleep = "echo $$ > .git/hook-pid; exec sleep 60";
    for (state, hook) in [
        ("stopped", "pre-commit"),
        ("stopped once it was made", "post-commit"),
    ] {
        let planted = changed(&format!("recorded-{hook}"));
        planted.hook(hook, sleep);
        record.add(state, &planted, planted.shown(&CHANGED), |shown| {
            press_and_stop(&planted, shown, ".git/hook-pid")
        });
    }
    record.state("changed since it was shown", |planted| {
        planted.write("src/app.ts", "another text\n");
        planted.remove("src/new.ts");
    });
    record.state("another branch", |planted| {
        planted.git(&["switch", "-qc", "other"]);
    });
    let refuse = "echo 'src/app.ts: 1 problem' >&2; echo 'Tests failed.' >&2; exit 1";
    record.state("refused by a hook", |planted| {
        planted.hook("pre-commit", refuse);
    });
    record.state("refused, and another Git holds the index", |planted| {
        planted.hook("pre-commit", refuse);
        AnotherGit::after_the_commit(planted, LetGo::Never)
    });
    record.state("refused by signing", |planted| {
        planted.git(&["config", "commit.gpgsign", "true"]);
        planted.git(&["config", "gpg.format", "ssh"]);
        planted.git(&["config", "user.signingkey", "/no/such/key"]);
    });
    // Each version of `ssh-keygen` words this its own way.
    let signing = record.0.last_mut().unwrap();
    assert_eq!(signing["answer"]["by"], "signing", "{signing}");
    signing["answer"]["output"] = json!([
        "error: Load key \"/no/such/key\": No such file or directory",
        "fatal: failed to write commit object",
    ]);
    record.state("refused by Git", |planted| {
        planted.hook("commit-msg", ": > \"$1\"");
    });
    record.state("another Git holds the index", |planted| {
        planted.write(".git/index.lock", "");
    });
    record.state("a merge is stopped", |planted| {
        let head = planted.git(&["rev-parse", "HEAD"]);
        planted.write(".git/MERGE_HEAD", head + "\n");
    });
    let planted = changed("recorded-no-name");
    planted.git(&["config", "--unset", "user.email"]);
    record.add("no email", &planted, planted.shown(&CHANGED), |shown| {
        without_own_settings(|| planted.press(shown))
    });
    let planted = changed("recorded-no-tick");
    planted.git(&["rm", "-q", "--cached", ".env"]);
    planted.nested("tools/worktree");
    let shown = planted.shown(&["src/app.ts", ".env", "tools/worktree"]);
    record.add("no tick", &planted, shown, |shown| planted.press(shown));
    let planted = changed("recorded-no-subject");
    let blank = planted.press_on(Some("main"), " ", Vec::new());
    record.0.push(json!({
        "state": "no subject", "args": args(" ", Some("main"), &[]), "answer": blank,
    }));
    record.0
}

fn compare(command: &str, calls: &[Value]) {
    let text = serde_json::to_string_pretty(calls).unwrap() + "\n";
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/git-screen");
    let file = folder.join(format!("{command}.json"));
    if std::env::var_os("ATLAS_WRITE_GIT_SCREEN").is_some() {
        fs::write(&file, &text).unwrap();
    }
    let kept = fs::read_to_string(&file).unwrap_or_default();
    assert!(
        kept == text,
        "{} is not what Rust answers: \
                run ATLAS_WRITE_GIT_SCREEN=1 cargo test --manifest-path src-tauri/Cargo.toml -p git-review --lib repository_commit",
        file.display()
    );
}

#[test]
fn the_recorded_commits_hold_every_state_of_the_answer() {
    let calls = recorded();
    let states: std::collections::BTreeSet<&str> = calls
        .iter()
        .filter_map(|call| call["answer"]["state"].as_str())
        .collect();
    let every = [
        "branchMoved",
        "changed",
        "committed",
        "locked",
        "noIdentity",
        "noSubject",
        "notAllowed",
        "operation",
        "refused",
        "stopped",
    ];
    assert!(states.into_iter().eq(every));
    compare("git_commit_chosen", &calls);
}

#[test]
fn the_recorded_stop_says_whether_a_commit_ran() {
    let planted = changed("recorded-stop");
    let call = |state: &str, answer: bool| json!({ "state": state, "args": {}, "answer": answer });
    let idle = block_on(git_commit_stop(planted.vault())).unwrap();
    planted.hook("pre-commit", "echo $$ > .git/hook-pid; exec sleep 60");
    let (ready, vault) = (planted.work.join(".git/hook-pid"), planted.vault());
    let shown = planted.shown(&CHANGED);
    let stopped = std::thread::scope(|scope| {
        let stop = scope.spawn(|| {
            super::hooks::wait_for(&ready);
            block_on(git_commit_stop(vault)).unwrap()
        });
        planted.press(shown);
        stop.join().unwrap()
    });
    let calls = [call("no commit runs", idle), call("a commit runs", stopped)];
    compare("git_commit_stop", &calls);
}
