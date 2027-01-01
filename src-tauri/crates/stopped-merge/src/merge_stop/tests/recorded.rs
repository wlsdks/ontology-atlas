//! The recorded answers in `tests/fixtures/git-screen/` that the page's tests are built from, by the
//! state of the repository and in the order they were asked. `ATLAS_WRITE_GIT_SCREEN=1` rewrites
//! them. A stamp, a question and a number differ from run to run, so the record has a steady word in
//! their place.

use super::*;

/// The calls of every command, as they are recorded.
#[derive(Default)]
struct Recorder {
    calls: BTreeMap<&'static str, Vec<Value>>,
}

impl Recorder {
    fn note(&mut self, command: &'static str, state: &str, args: Value, answer: &Value) {
        let mut call = json!({ "state": state, "args": args, "answer": answer });
        steady(&mut call["answer"]);
        self.calls.entry(command).or_default().push(call);
    }

    /// What the page asks for when it opens on this repository.
    fn reads(&mut self, planted: &Planted, state: &str) {
        let answer = stopped(planted);
        self.note("git_stopped", state, json!({}), &answer);
        for file in answer["files"].as_array().into_iter().flatten() {
            let path = file["path"].as_str().unwrap();
            let lines = git_conflict_lines(planted.vault(), path.to_string());
            let lines = json!(lines.unwrap());
            self.note("git_conflict_lines", state, json!({ "path": path }), &lines);
        }
        self.asks(planted, state);
    }

    fn asks(&mut self, planted: &Planted, state: &str) -> Value {
        let answer = asked(planted);
        self.note("git_merge_abort_ask", state, json!({}), &answer);
        answer
    }

    fn settles(&mut self, planted: &Planted, state: &str, path: &str, choice: (&str, Choice)) {
        let args = json!({
            "path": path,
            "stamp": format!("stamp of {path}"),
            "choice": choice.0,
        });
        let answer = choose(planted, path, choice.1);
        self.note("git_conflict_settle", state, args, &answer);
    }

    fn aborts(&mut self, planted: &Planted, state: &str) {
        let question = self.asks(planted, state);
        let answer = aborted(planted, &question);
        self.note(
            "git_merge_abort",
            state,
            json!({ "question": "question" }),
            &answer,
        );
    }
}

/// The answers of Finish, on a merge of its own.
fn finishes(recorder: &mut Recorder) {
    let planted = usual("recorded-finish");
    super::finish::with_a_name(&planted);
    let mut press = |state: &str, stamp: Option<&str>| {
        let now = file(&planted, "a.txt");
        let stamp = stamp.unwrap_or_else(|| now["stamp"].as_str().unwrap());
        let shown = json!({ "path": "a.txt", "stamp": stamp });
        let files = vec![serde_json::from_value(shown).unwrap()];
        let answer = json!(git_merge_finish(planted.vault(), files).unwrap());
        let args = json!({ "files": [{ "path": "a.txt", "stamp": "stamp of a.txt" }] });
        recorder.note("git_merge_finish", state, args, &answer);
    };
    press("a conflict is open", None);
    planted.write("a.txt", "one\nboth\nthree\n");
    press("a file changed since", Some("another"));
    press("all settled", None);
}

fn steady(value: &mut Value) {
    let path = value["path"].as_str().map(str::to_string);
    match value {
        Value::Object(fields) => {
            for (name, field) in fields {
                match name.as_str() {
                    "stamp" => {
                        let of = path.clone().unwrap_or_default();
                        *field = json!(format!("stamp of {of}"));
                    }
                    "hash" if field.as_str().is_some_and(|hash| hash.len() == 40) => {
                        *field = json!("0123456789012345678901234567890123456789");
                    }
                    "file" => *field = json!("/work/shop/.git/index.lock"),
                    "question" => *field = json!("question"),
                    "reason"
                        if field
                            .as_str()
                            .is_some_and(|it| crate::classify::is_over_the_index_lock(it)) =>
                    {
                        let lock = "/work/shop/.git/index.lock";
                        *field = json!(format!("fatal: Unable to create '{lock}': File exists."));
                    }
                    "putBack" if field.is_u64() => *field = json!(1),
                    _ => steady(field),
                }
            }
        }
        Value::Array(items) => items.iter_mut().for_each(steady),
        _ => {}
    }
}

const PAGE: &str = "---\nkind: domain\ntitle: Orders\n---\n\nAn order waits for the payment.\n";

/// One conflict of every shape, with files that came cleanly.
fn every_shape() -> Planted {
    let ours = PAGE.replace("the payment", "the card payment");
    let theirs = PAGE.replace("the payment", "the bank payment");
    let sides = Sides {
        before: &[
            ("map/orders.md", PAGE),
            ("src/both.ts", COMMON),
            ("src/theirs-gone.ts", COMMON),
            ("src/ours-gone.ts", COMMON),
            ("cover.png", "\0one"),
            (".env", "TOKEN=never-sent\n"),
            ("src/clean.ts", "old\n"),
        ],
        ours: &[
            Write("map/orders.md", ours.as_bytes()),
            Write("src/both.ts", OURS),
            Write("src/theirs-gone.ts", OURS),
            Remove("src/ours-gone.ts"),
            Write("cover.png", b"\0ours"),
            Write(".env", b"TOKEN=never-sent-ours\n"),
        ],
        theirs: &[
            Write("map/orders.md", theirs.as_bytes()),
            Write("src/both.ts", THEIRS),
            Remove("src/theirs-gone.ts"),
            Write("src/ours-gone.ts", THEIRS),
            Write("cover.png", b"\0theirs"),
            Write(".env", b"TOKEN=never-sent-theirs\n"),
            Write("src/clean.ts", b"new\n"),
            Write("src/added.ts", b"added\n"),
        ],
    };
    sides.stop("recorded-shapes")
}

fn merge(recorder: &mut Recorder) {
    let planted = every_shape();
    recorder.reads(&planted, "every shape");
    recorder.settles(
        &planted,
        "every shape",
        "cover.png",
        ("theirs", Choice::Theirs),
    );
    recorder.settles(&planted, "every shape", ".env", ("ours", Choice::Ours));
    let edited = "src/theirs-gone.ts";
    planted.write(edited, "edited\n");
    recorder.settles(
        &planted,
        "an edited file",
        edited,
        ("delete", Choice::Delete),
    );
    let kept = ("keep", Choice::Keep);
    recorder.settles(&planted, "every shape", "src/ours-gone.ts", kept);
    // One mark deleted by hand.
    planted.write("src/both.ts", "one\nours\n=======\ntheirs\n>>>>>>> side\n");
    recorder.reads(&planted, "some settled");
    planted.write("src/both.ts", "one\nboth\nthree\n");
    planted.write("map/orders.md", PAGE);
    recorder.reads(&planted, "all settled");
    planted.write("src/clean.ts", "edited\n");
    recorder.aborts(&planted, "an edit on top of the merge");
    recorder.reads(&planted, "nothing unfinished");
}

fn refused(recorder: &mut Recorder) {
    let planted = usual("recorded-refused");
    let question = asked(&planted);
    planted.write("a.txt", "edited since\n");
    let state = "a file changed since";
    let answer = aborted(&planted, &question);
    recorder.note(
        "git_merge_abort",
        state,
        json!({ "question": "question" }),
        &answer,
    );
    let args = json!({ "path": "a.txt", "stamp": "stamp of a.txt", "choice": "ours" });
    let (path, stamp) = ("a.txt".to_string(), "another".to_string());
    let answer = git_conflict_settle(planted.vault(), path, stamp, Choice::Ours, None);
    recorder.note("git_conflict_settle", state, args, &json!(answer.unwrap()));

    let refuses = "case \" $* \" in *' merge --abort '*) \
         echo 'error: could not do it' >&2; exit 128;; esac";
    {
        let _refusing = with_git(&planted, "2.54.0", refuses);
        recorder.aborts(&planted, "Git refuses");
    }
    not_back(recorder);
    planted.write(".git/index.lock", "");
    let state = "another Git holds the lock";
    recorder.settles(&planted, state, "a.txt", ("ours", Choice::Ours));
    recorder.aborts(&planted, state);
    planted.remove(".git/index.lock");
    fill_the_store(&planted);
    recorder.settles(
        &planted,
        "no room to hold it",
        "a.txt",
        ("ours", Choice::Ours),
    );
    planted.write("brought.txt", "edited\n");
    recorder.asks(&planted, "no room to hold it");
    let _old = with_git(&planted, "2.37.7", ":");
    recorder.reads(&planted, "a Git before 2.38");
}

/// Another Git takes the lock once a press has changed the index.
fn not_back(recorder: &mut Recorder) {
    let state = "the index cannot be put back";
    let planted = || {
        let planted = usual("recorded-not-back");
        planted.write("mine.txt", "mine\n");
        planted.git(&["add", "mine.txt"]);
        let locks = format!(
            "case \" $* \" in *' --index-info '*) git \"$@\"; said=$?\n\
             : > '{}'; exit $said;; esac",
            planted.work.join(".git/index.lock").display()
        );
        let locking = with_git(&planted, "2.54.0", &locks);
        (planted, locking)
    };
    let (settled, locking) = planted();
    recorder.settles(&settled, state, "a.txt", ("theirs", Choice::Theirs));
    drop(locking);
    let (aborted, _locking) = planted();
    recorder.aborts(&aborted, state);
}

/// `side` and `main` changed one line, and Git was stopped by `act`.
fn stopped_by(label: &str, act: &[&str]) -> Planted {
    let planted = Planted::unborn(label);
    planted.two_sides("shared.txt");
    planted.tries(act);
    planted
}

fn other_acts(recorder: &mut Recorder) {
    let rebase = stopped_by("recorded-rebase", &["rebase", "side"]);
    recorder.reads(&rebase, "rebase");
    let pick = stopped_by("recorded-pick", &["cherry-pick", "side"]);
    recorder.reads(&pick, "cherry-pick");
    let revert = stopped_by("recorded-revert", &["revert", "--no-edit", "main~1"]);
    recorder.reads(&revert, "revert");
    let bisect = stopped_by("recorded-bisect", &["bisect", "start"]);
    recorder.reads(&bisect, "bisect");

    let list = stopped_by("recorded-list", &["cherry-pick", "side", "side~1"]);
    list.write("shared.txt", "one\nboth\nthree\n");
    list.commit_all("both");
    recorder.reads(&list, "only the list is left");

    let patches = Planted::unborn("recorded-patches");
    patches.two_sides("shared.txt");
    let mail = patches.git(&["format-patch", "-1", "--stdout", "side"]);
    patches.write(".git/side.patch", mail + "\n");
    patches.tries(&["am", "--3way", ".git/side.patch"]);
    recorder.reads(&patches, "patches");

    let several = Planted::new("recorded-several", &[("a.txt", COMMON)]);
    for name in ["first", "second"] {
        several.git(&["switch", "-qc", name, "main"]);
        several.write(&format!("{name}.txt"), "one\n");
        several.commit_all(name);
    }
    several.git(&["switch", "-q", "main"]);
    several.write("own.txt", "own\n");
    several.commit_all("own");
    several.git(&["merge", "--no-commit", "first", "second"]);
    recorder.reads(&several, "a merge of two branches at once");
}

#[test]
fn the_recorded_answers_are_what_the_commands_give() {
    let mut recorder = Recorder::default();
    let outside = test_folder::TestFolder::plain("recorded-outside");
    let vault = outside.to_string_lossy().into_owned();
    let answer = json!(git_stopped(vault).unwrap());
    recorder.note("git_stopped", "outside a repository", json!({}), &answer);
    merge(&mut recorder);
    refused(&mut recorder);
    finishes(&mut recorder);
    other_acts(&mut recorder);
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/git-screen");
    for (command, calls) in recorder.calls {
        let text = serde_json::to_string_pretty(&calls).unwrap() + "\n";
        assert!(!text.contains("never-sent"), "{command}");
        let file = folder.join(format!("{command}.json"));
        if std::env::var_os("ATLAS_WRITE_GIT_SCREEN").is_some() {
            fs::write(&file, &text).unwrap();
        }
        let on_disk = fs::read_to_string(&file).unwrap_or_default();
        assert_eq!(
            on_disk, text,
            "{command} is recorded otherwise: \
             run ATLAS_WRITE_GIT_SCREEN=1 cargo test --manifest-path src-tauri/Cargo.toml -p stopped-merge --lib merge_stop"
        );
    }
}
