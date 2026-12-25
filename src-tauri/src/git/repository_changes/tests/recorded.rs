//! The recorded answers in `tests/fixtures/git-screen/` that the page's tests are built from: each
//! state of a repository by its name, made by Git itself. `ATLAS_WRITE_GIT_SCREEN=1` rewrites them.
//!
//! A stamp is made with a key of this process, so the record says `stamp of <path>` in its place.
//!
//! A link and a mode are none on Windows, and a name in another letter case is a second file on a
//! disk that tells the two apart, so one kind of computer writes the record and compares it.

use std::fs;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::Path;

use super::*;
use crate::git::PageIndexes;

/// One byte more than the largest file that starts ticked.
const OVER_50_MB: u64 = 50 * 1024 * 1024 + 1;
const POINTER: &str = "version https://git-lfs.github.com/spec/v1\noid sha256:4d7a\nsize 12345\n";

fn document(kind: &str, title: &str, body: &str) -> String {
    format!("---\nkind: {kind}\ntitle: {title}\n---\n\n{body}\n")
}

/// One of every kind of change, in and out of the folder `map`.
fn every_kind() -> Planted {
    let planted = Planted::unborn("changes-every-kind");
    commit_every_kind(&planted);
    change_every_kind(&planted);
    planted
}

const LONG: &str = "The customer pays for the basket and gets an order number, which the warehouse uses to find the parcel before it leaves.";

fn commit_every_kind(planted: &Planted) {
    let orders = format!("- The basket.\n\n{LONG}\nIt is {LONG}");
    planted.write("map/orders.md", document("domain", "Orders", &orders));
    let refunds = document("capability", "Refund an order", "Money back.");
    planted.write("map/refunds.md", refunds);
    let ship = document("capability", "Ship an order", &numbered(12));
    planted.write("map/old-name.md", ship);
    planted.write("src/app.ts", numbered(30));
    planted.write("src/long.ts", numbered(1_001));
    planted.write("src/gone.ts", numbered(3));
    planted.write("src/data.bin", b"\0one");
    planted.write("src/photo.png", b"\0one");
    planted.write("src/run.sh", "#!/bin/sh\necho one\n");
    planted.write(".gitattributes", "*.psd filter=lfs\n");
    planted.write("cover.psd", POINTER);
    planted.write("README", "one\n");
    planted.nested("lib/shared");
    planted.write(
        ".gitmodules",
        "[submodule \"shared\"]\n\tpath = lib/shared\n\turl = https://example.invalid/shared\n",
    );
    planted.commit_all("everything");
}

fn change_every_kind(planted: &Planted) {
    let buyer = LONG.replace("customer", "buyer");
    let orders = format!("- The basket, and what is in it.\n\n{buyer}\nIt was {LONG}");
    planted.write(
        "map/orders.md",
        document("domain", "Orders and baskets", &orders),
    );
    planted.remove("map/refunds.md");
    let track = document("capability", "Track a parcel", "Where it is now.");
    planted.write("map/new.md", track);
    planted.git(&["mv", "map/old-name.md", "map/new-name.md"]);
    planted.git(&["reset", "-q"]);
    planted.git(&["add", "-N", "map/new-name.md"]);
    let app = numbered(30).replace("line 3\n", "line three\n");
    planted.write("src/app.ts", app.replace("line 25\n", ""));
    planted.write("src/long.ts", numbered(1_001).replace("line", "row"));
    planted.remove("src/gone.ts");
    planted.write("src/data.bin", b"\0two!");
    planted.write("src/photo.png", b"\0three");
    planted.write("src/new.ts", numbered(4));
    planted.write("cover.psd", POINTER.replace("4d7a", "9f00"));
    planted.write("README", "two\n");
    planted.write(".env", "TOKEN=never-sent\n");
    let shared = planted.work.join("lib/shared");
    fs::write(shared.join("inner.txt"), "two\n").unwrap();
    planted.commit_in(&shared);
    fs::write(shared.join("inner.txt"), "three\n").unwrap();
    planted.nested("tools/worktree");
    let video = fs::File::create(planted.work.join("video.mov")).unwrap();
    video.set_len(OVER_50_MB).unwrap();
    make_runnable(&planted.work.join("src/run.sh"));
    symlink("../README", planted.work.join("src/link")).unwrap();
}

fn make_runnable(file: &Path) {
    fs::set_permissions(file, fs::Permissions::from_mode(0o755)).unwrap();
}

/// Something staged: what starts ticked is then only that.
fn staged() -> Planted {
    let files = ["whole.ts", "partly.ts", "not.ts"];
    let planted = Planted::new("changes-staged", &files.map(|file| (file, "one\n")));
    for file in files {
        planted.write(file, "two\n");
    }
    planted.git(&["add", "whole.ts", "partly.ts"]);
    planted.write("partly.ts", "three\n");
    planted
}

/// The files that cannot be committed one by one, each for its own reason.
fn without_a_tick() -> Planted {
    let planted = Planted::new(
        "changes-no-tick",
        &[
            (".gitattributes", "*.locked filter=lock\n* text=auto\n"),
            ("kept/removed.txt", "one\n"),
            ("kept/ends.txt", "one\ntwo\n"),
            ("away/other.txt", "one\n"),
        ],
    );
    planted.git(&["rm", "-q", "--cached", "kept/removed.txt"]);
    planted.git(&["sparse-checkout", "set", "kept"]);
    planted.git(&["config", "filter.lock.clean", "false"]);
    planted.write("kept/new.locked", "two\n");
    planted.write("away/new.txt", "one\n");
    planted.write("kept/ends.txt", "one\r\ntwo\r\n");
    planted
}

fn letter_case() -> Planted {
    let planted = Planted::new("changes-letter-case", &[("Note.txt", "one\n")]);
    planted.git(&["mv", "Note.txt", "note.txt"]);
    planted
}

fn stopped(label: &str, act: &[&str]) -> Planted {
    let planted = Planted::unborn(label);
    planted.two_sides("shared.txt");
    planted.tries(act);
    planted
}

/// Two conflicts that a squash left, one of them settled by hand.
fn conflicts_of_no_act() -> Planted {
    let planted = Planted::unborn("changes-no-act");
    planted.write("open.txt", "one\n");
    planted.two_sides("settled.txt");
    planted.git(&["switch", "-q", "side"]);
    planted.write("open.txt", "theirs\n");
    planted.commit_all("theirs too");
    planted.git(&["switch", "-q", "main"]);
    planted.write("open.txt", "ours\n");
    planted.commit_all("ours too");
    planted.tries(&["merge", "--squash", "side"]);
    planted.write("settled.txt", "one\nboth\nthree\n");
    planted
}

fn patches() -> Planted {
    let planted = Planted::unborn("changes-patches");
    planted.two_sides("shared.txt");
    let mail = planted.git(&["format-patch", "-1", "--stdout", "side"]);
    planted.write(".git/side.patch", mail + "\n");
    planted.tries(&["am", "--3way", ".git/side.patch"]);
    planted
}

fn hooks_and_lock() -> Planted {
    let planted = Planted::new("changes-locked", &[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    for hook in ["pre-commit", "pre-push"] {
        let file = format!(".git/hooks/{hook}");
        planted.write(&file, "#!/bin/sh\nexit 0\n");
        make_runnable(&planted.work.join(file));
    }
    planted.write(".git/index.lock", "");
    planted
}

/// `answer` without what differs from one run to the next.
fn steady(planted: &Planted, mut answer: Value) -> Value {
    let stamp = |file: &mut Value| {
        if file["stamp"].is_string() {
            file["stamp"] = json!(format!("stamp of {}", file["path"].as_str().unwrap()));
        }
    };
    if let Some(files) = answer.as_array_mut() {
        files.iter_mut().for_each(stamp);
        return answer;
    }
    if let Some(rows) = answer["rows"].as_array_mut() {
        rows.iter_mut().for_each(stamp);
        answer["tookMs"] = json!(80);
    }
    if let Some(lock) = answer["lock"].as_object_mut() {
        let file = lock["file"].as_str().unwrap();
        lock["file"] = json!(file.replace(&planted.vault(), "/work/shop"));
        lock["forSeconds"] = json!(3);
    }
    answer
}

fn states() -> Vec<(&'static str, Planted)> {
    let unborn = Planted::unborn("changes-unborn");
    unborn.write("first.txt", "one\n");
    let detached = Planted::new("changes-detached", &[("a.txt", "one\n")]);
    detached.git(&["switch", "-q", "--detach"]);
    let clean = Planted::new("changes-clean", &[("a.txt", "one\n")]);
    let revert = ["revert", "--no-edit", "main~1"];
    vec![
        ("nothing changed", clean),
        ("no branch", detached),
        ("no commit yet", unborn),
        ("staged", staged()),
        ("no tick", without_a_tick()),
        ("letter case", letter_case()),
        ("merge", stopped("changes-merge", &["merge", "side"])),
        ("rebase", stopped("changes-rebase", &["rebase", "side"])),
        ("patches", patches()),
        (
            "cherry-pick",
            stopped("changes-pick", &["cherry-pick", "side"]),
        ),
        ("revert", stopped("changes-revert", &revert)),
        ("bisect", stopped("changes-bisect", &["bisect", "start"])),
        ("conflicts of no act", conflicts_of_no_act()),
        ("another Git holds the lock", hooks_and_lock()),
    ]
}

fn recorded() -> [(&'static str, Vec<Value>); 2] {
    let outside = crate::test_folder::TestFolder::plain("changes-outside");
    let outside = outside.to_string_lossy().into_owned();
    let call = |state: &str, answer: Value| json!({ "state": state, "args": {}, "answer": answer });
    let mut changes = vec![call("outside a repository", Value::Null)];
    let mut counts = vec![call("outside a repository", Value::Null)];
    assert!(
        repository_changes(&outside, &PageIndexes::default())
            .unwrap()
            .is_none()
    );
    assert!(changed_file_count(&outside, &PageIndexes::default()).is_none());
    let mut record = |state: &str, planted: &Planted, vault: &str| {
        let answer = steady(planted, changes_of(vault));
        changes.push(call(state, answer));
        let count = changed_file_count(&vault, &PageIndexes::default());
        counts.push(call(state, json!(count)));
    };
    let every = every_kind();
    let map = every.work.join("map");
    record("every kind", &every, &map.to_string_lossy());
    for (state, planted) in states() {
        record(state, &planted, &planted.vault());
    }
    [
        ("git_repository_changes", changes),
        ("git_changed_file_count", counts),
    ]
}

/// The files whose lines the page asks for in the state `every kind`, and three more: one cut at
/// the most lines that are shown, one over the longest patch, and one with a very long line.
fn recorded_lines() -> Vec<Value> {
    let every = every_kind();
    every.write("src/cut.txt", "x\n".repeat(3_001));
    every.write("src/generated.txt", "0123456789\n".repeat(200_000));
    let line = "a = b; ".repeat(2_500);
    every.write("src/minified.js", format!("{line}\n"));
    every.git(&["add", "-N", "src/minified.js"]);
    let mut calls = Vec::new();
    let mut record =
        |state: &str, planted: &Planted, commit: Option<&str>, files: &[&str], open: &[&str]| {
            let answer = steady(planted, planted.lines(commit, files, open));
            let asked: Vec<Value> = files
                .iter()
                .map(|path| json!({ "path": path, "oldPath": null }))
                .collect();
            let args = json!({ "commit": commit, "files": asked, "open": open });
            calls.push(json!({ "state": state, "args": args, "answer": answer }));
        };
    let documents = [
        "map/new-name.md",
        "map/new.md",
        "map/orders.md",
        "map/refunds.md",
    ];
    record("every kind", &every, None, &documents, &[]);
    let code = ["src/app.ts", "src/gone.ts", "src/new.ts", "README"];
    record("every kind", &every, None, &code, &[]);
    let without = [
        ".env",
        "src/data.bin",
        "src/photo.png",
        "cover.psd",
        "lib/shared",
        "src/link",
        "src/run.sh",
        "src/long.ts",
        "src/generated.txt",
        "src/nowhere.ts",
        "tools/worktree",
        "video.mov",
    ];
    record("every kind", &every, None, &without, &[]);
    record(
        "every kind",
        &every,
        None,
        &["src/cut.txt"],
        &["src/cut.txt"],
    );
    record("every kind", &every, None, &["src/minified.js"], &[]);
    let merge = stopped("changes-merge", &["merge", "side"]);
    record("merge", &merge, None, &["shared.txt"], &[]);
    let head = merge.git(&["rev-parse", "HEAD"]);
    record(
        "merge",
        &merge,
        Some(&head),
        &["shared.txt", "nowhere.txt"],
        &[],
    );
    calls.insert(
        0,
        json!({
            "state": "outside a repository",
            "args": { "commit": null, "files": [], "open": [] },
            "answer": null,
        }),
    );
    calls
}

#[test]
fn the_recorded_lines_hold_every_shape_of_the_answer() {
    let calls = recorded_lines();
    let files = calls.iter().filter_map(|call| call["answer"].as_array());
    let files: Vec<&Value> = files.flatten().collect();
    for why in [
        "secret",
        "binary",
        "image",
        "lfs",
        "submodule",
        "link",
        "permissions",
        "folded",
        "tooLarge",
        "unreadable",
        "noTick",
    ] {
        let has = files.iter().any(|file| file["content"]["why"] == why);
        assert!(has, "no file says {why}");
    }
    let cut = files
        .iter()
        .find(|file| file["path"] == "src/cut.txt")
        .unwrap();
    assert_eq!(of(cut, &["changed", "shown"]), json!([3_001, 3_000]));
    // One call a line: three thousand lines of a file, a field on each, are no use to a reader.
    let calls: Vec<String> = calls.iter().map(Value::to_string).collect();
    compare("git_file_lines", &format!("[\n{}\n]\n", calls.join(",\n")));
}

fn compare(command: &str, text: &str) {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/git-screen");
    assert!(!text.contains("never-sent"), "{command} sent a secret");
    let file = folder.join(format!("{command}.json"));
    if std::env::var_os("ATLAS_WRITE_GIT_SCREEN").is_some() {
        fs::write(&file, text).unwrap();
    }
    let kept = fs::read_to_string(&file).unwrap_or_default();
    assert!(
        kept == text,
        "{} is not what Rust answers: \
                run ATLAS_WRITE_GIT_SCREEN=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib git::repository_changes",
        file.display()
    );
}

#[test]
fn the_repository_tabs_stubs_serve_what_rust_answers() {
    for (command, calls) in recorded() {
        compare(
            command,
            &(serde_json::to_string_pretty(&calls).unwrap() + "\n"),
        );
    }
}
