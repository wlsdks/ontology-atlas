//! The recorded answers behind `tests/fixtures/git-screen/`, which every browser stub of the Git
//! screen serves: each command run on one planted repository with fixed dates, compared on every
//! run. `ATLAS_WRITE_GIT_SCREEN=1` rewrites the files.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Value, json};

use crate::git::commits::{git_diff, git_history};
use crate::git::document::version_text::{git_text_at, git_text_before};
use crate::git::incoming::git_incoming;
use crate::git::passages::git_passages;
use crate::git::status::git_status;

/// 2026-12-20T09:00:00+09:00, when the first commit was made.
const START: u64 = 1_797_724_800;

struct Planted {
    _dir: crate::test_folder::TestFolder,
    work: PathBuf,
    hours: std::cell::Cell<u64>,
}

impl Planted {
    fn git_in(&self, folder: &Path, author: &str, args: &[&str]) -> String {
        let date = format!("{} +0900", START + self.hours.get() * 3600);
        let email = format!("{}@example.invalid", author.to_lowercase());
        let out = Command::new("git")
            .args(["-c", "commit.gpgsign=false", "-c", "core.autocrlf=false"])
            .args(args)
            .current_dir(folder)
            .env(
                "GIT_CONFIG_GLOBAL",
                if cfg!(windows) { "NUL" } else { "/dev/null" },
            )
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_AUTHOR_NAME", author)
            .env("GIT_COMMITTER_NAME", author)
            .env("GIT_AUTHOR_EMAIL", &email)
            .env("GIT_COMMITTER_EMAIL", &email)
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    fn git(&self, args: &[&str]) -> String {
        self.git_in(&self.work, "Mina", args)
    }

    /// Writes `files` in `folder` and commits them five hours after the last commit.
    fn commit(&self, folder: &Path, author: &str, message: &str, files: &[(&str, &str)]) {
        for (path, text) in files {
            write(folder, path, text);
        }
        self.hours.set(self.hours.get() + 5);
        self.git_in(folder, author, &["add", "--all"]);
        self.git_in(folder, author, &["commit", "-qm", message]);
    }

    fn vault(&self) -> String {
        self.work.join("map").to_string_lossy().into_owned()
    }
}

fn write(folder: &Path, path: &str, text: &str) {
    let file = folder.join(path);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, text).unwrap();
}

fn set_time(file: &Path, hours: u64) {
    let opened = fs::OpenOptions::new().write(true).open(file).unwrap();
    let time = UNIX_EPOCH + Duration::from_secs(START + hours * 3600);
    opened.set_modified(time).unwrap();
}

fn order(definition: &str, includes: &str) -> String {
    format!(
        "---\nuid: 5d0f3f3e-0001\nslug: capabilities/place-an-order\nkind: capability\ntitle: Place an order\n---\n\n# Place an order\n\n{definition}\n\n## Includes\n\n{includes}\n"
    )
}

fn refund(rule: &str) -> String {
    format!(
        "---\nuid: 5d0f3f3e-0002\nslug: capabilities/refund-an-order\nkind: capability\ntitle: Refund an order\n---\n\n# Refund an order\n\nThe money for an order goes back to the card it was paid with.\n\n## Rule\n\n{rule}\n"
    )
}

fn area(slug: &str, title: &str, last: &str) -> String {
    format!(
        "---\nuid: 5d0f3f3e-0003\nslug: domains/{slug}\nkind: domain\ntitle: {title}\n---\n\n# {title}\n\nThis area answers one question: what did a customer ask us for, and what do we still owe them?\n\n{last}\n"
    )
}

const PAID: &str = "A customer pays for the basket and gets an order number.";
const HELD: &str =
    "A customer pays for the basket, the stock is held, and an order number comes back.";

/// Two merged branches, a rename, a deletion, a secret-named document, two commits only here, three
/// only on the remote, one document changed on both sides, and an uncommitted folder.
fn planted() -> Planted {
    let dir = crate::test_folder::TestFolder::new("git-screen-answers");
    let work = dir.join("work");
    fs::create_dir_all(&work).unwrap();
    let planted = Planted {
        _dir: dir,
        work,
        hours: std::cell::Cell::new(0),
    };
    plant_history(&planted);
    plant_remote(&planted);
    plant_own_commits(&planted);
    leave_uncommitted(&planted);
    planted
}

fn plant_history(planted: &Planted) {
    let work = &planted.work;
    let git = |args: &[&str]| planted.git(args);
    git(&["init", "-q", "--object-format=sha1", "-b", "main"]);
    git(&["config", "core.abbrev", "7"]);
    git(&["config", "core.autocrlf", "false"]);
    planted.commit(
        work,
        "Mina",
        "Start the map",
        &[
            (
                "map/capabilities/place-an-order.md",
                &order(PAID, "- The basket.\n- The receipt."),
            ),
            (
                "map/capabilities/refund-an-order.md",
                &refund("A refund needs the order number."),
            ),
            (
                "map/domains/orders.md",
                &area("orders", "Orders", "Delivery is another area."),
            ),
            (
                "map/notes/old-plan.md",
                "# Old plan\n\nTry a phone line first.\n",
            ),
            ("src/app.txt", "app\n"),
        ],
    );
    git(&["switch", "-q", "-c", "refund-rules"]);
    planted.commit(
        work,
        "Jun",
        "Say who may refund an order",
        &[(
            "map/capabilities/refund-an-order.md",
            &refund("A refund needs the order number and a person of the support team."),
        )],
    );
    git(&["switch", "-q", "main"]);
    planted.commit(
        work,
        "Mina",
        "Hold the stock before the order number\n\nTwo customers bought the last item in one minute. The number now\ncomes after the stock is held, so the second one is told.\n\nCo-authored-by: Claude <noreply@example.invalid>",
        &[
            ("map/capabilities/place-an-order.md", &order(HELD, "- The basket.\n- The receipt.\n- The hold on the stock.")),
            ("src/app.txt", "app holds\n"),
            ("src/stock.txt", "stock\n"),
        ],
    );
    planted.hours.set(planted.hours.get() + 5);
    git(&[
        "merge",
        "-q",
        "--no-ff",
        "-m",
        "Merge branch 'refund-rules'",
        "refund-rules",
    ]);
    planted.commit(work, "Jun", "주문 취소 문서를 더한다", &[(
        "map/capabilities/cancel-an-order.md",
        "---\nuid: 5d0f3f3e-0004\nslug: capabilities/cancel-an-order\nkind: capability\ntitle: Cancel an order\ndisplay_ko: 주문 취소\n---\n\n# 주문 취소\n\n손님이 배송 전에 주문을 취소하면 잡아 둔 재고를 바로 푼다.\n",
    )]);
}

/// Two commits that touch the folder and one that does not, from another clone.
fn plant_remote(planted: &Planted) {
    let work = &planted.work;
    let git = |args: &[&str]| planted.git(args);
    let origin = work.with_file_name("origin.git");
    let (origin, colleague) = (origin.to_string_lossy(), work.with_file_name("colleague"));
    git(&[
        "init",
        "-q",
        "--bare",
        "--object-format=sha1",
        "-b",
        "main",
        &origin,
    ]);
    git(&["remote", "add", "origin", &origin]);
    git(&["push", "-q", "-u", "origin", "main"]);
    git(&["clone", "-q", &origin, &colleague.to_string_lossy()]);
    planted.commit(&colleague, "Jun", "Tell the customer when the stock is gone", &[(
        "map/capabilities/place-an-order.md",
        &order(
            "A customer pays for the basket, the stock is held, and an order number or a refusal comes back.",
            "- The basket.\n- The receipt.\n- The hold on the stock.",
        ),
    )]);
    planted.commit(&colleague, "Jun", "Describe the delivery area", &[(
        "map/domains/delivery.md",
        "---\nuid: 5d0f3f3e-0005\nslug: domains/delivery\nkind: domain\ntitle: Delivery\n---\n\n# Delivery\n\nThis area brings a packed order to the door.\n",
    )]);
    planted.commit(
        &colleague,
        "Jun",
        "Change the app alone",
        &[("src/app.txt", "app waits\n")],
    );
    planted.git_in(&colleague, "Jun", &["push", "-q", "origin", "main"]);
}

fn plant_own_commits(planted: &Planted) {
    let work = &planted.work;
    planted.git(&["mv", "map/domains/orders.md", "map/domains/sales.md"]);
    planted.commit(
        work,
        "Mina",
        "Call the area Sales",
        &[(
            "map/domains/sales.md",
            &area("sales", "Sales", "Delivery is another area."),
        )],
    );
    fs::remove_file(work.join("map/notes/old-plan.md")).unwrap();
    planted.commit(
        work,
        "Mina",
        "Drop the old plan and note where the keys are",
        &[("map/credentials/keys.md", "# Keys\n\nnever-sent-first\n")],
    );
}

/// One edited document that changed on the remote too, one whose staged text is a third one, a new
/// one, and a secret-named one, each with a fixed time.
fn leave_uncommitted(planted: &Planted) {
    let work = &planted.work;
    let git = |args: &[&str]| planted.git(args);
    git(&["fetch", "-q"]);
    for path in git(&["ls-files", "map"]).lines() {
        set_time(&work.join(path), planted.hours.get());
    }
    set_time(&work.join(".git/FETCH_HEAD"), planted.hours.get() + 1);
    write(
        work,
        "map/capabilities/refund-an-order.md",
        &refund("A staged rule."),
    );
    git(&["add", "map/capabilities/refund-an-order.md"]);
    for (path, text) in [
        (
            "map/capabilities/refund-an-order.md",
            refund("A refund needs the order number, once.").as_str(),
        ),
        (
            "map/capabilities/place-an-order.md",
            &order(
                HELD,
                "- The basket.\n- The hold on the stock, for ten minutes.",
            ),
        ),
        (
            "map/capabilities/track-an-order.md",
            "# Track an order\n\nA customer sees where the order is.\n",
        ),
        ("map/credentials/keys.md", "# Keys\n\nnever-sent-second\n"),
    ] {
        write(work, path, text);
        set_time(&work.join(path), planted.hours.get() + 2);
    }
}

/// `answer` without what differs from one machine or minute to the next.
fn steady(answer: impl Serialize) -> Value {
    fn settle(value: &mut Value) {
        match value {
            Value::Array(items) => items.iter_mut().for_each(settle),
            Value::Object(fields) => {
                for (name, value) in fields {
                    match name.as_str() {
                        "relativeTime" => *value = json!("2 days ago"),
                        "repoRoot" => *value = json!("/planted"),
                        _ => settle(value),
                    }
                }
            }
            _ => {}
        }
    }
    let mut value = serde_json::to_value(answer).unwrap();
    settle(&mut value);
    value
}

/// Each command's calls as the page makes them, `vaultPath` left out, with their answers.
fn recorded(planted: &Planted) -> Vec<(&'static str, Vec<Value>)> {
    let vault = || planted.vault();
    let call = |args: Value, answer: Value| json!({ "args": args, "answer": answer });
    let history = |path: Option<&str>| {
        let answer = git_history(vault(), Some(60), path.map(str::to_string)).unwrap();
        call(json!({ "limit": 60, "path": path }), steady(answer))
    };
    let passages = |commit: Option<&str>| {
        let answer = git_passages(vault(), commit.map(str::to_string)).unwrap();
        call(json!({ "commit": commit }), steady(answer))
    };
    let whole = history(None);
    let incoming = steady(git_incoming(vault()).unwrap());
    let uncommitted = passages(None);

    let mut documents = BTreeSet::new();
    let (mut all_passages, mut before, mut at) = (vec![uncommitted.clone()], vec![], vec![]);
    let rows = |answer: &Value| answer.as_array().unwrap().clone();
    let incoming_rows = rows(&incoming["commits"]);
    let own = rows(&whole["answer"]);
    for (row, is_own) in own
        .iter()
        .map(|row| (row, true))
        .chain(incoming_rows.iter().map(|row| (row, false)))
    {
        let commit = row["hash"].as_str().unwrap();
        let answer = passages(Some(commit));
        for document in rows(&answer["answer"]["documents"])
            .iter()
            .filter(|_| is_own)
        {
            let path = document["path"].as_str().unwrap().to_string();
            let args = json!({ "relativePath": path, "commit": commit });
            before.push(call(
                args.clone(),
                steady(git_text_before(vault(), path.clone(), commit.into()).unwrap()),
            ));
            at.push(call(
                args,
                steady(git_text_at(vault(), path.clone(), commit.into()).unwrap()),
            ));
            documents.insert(path);
        }
        all_passages.push(answer);
    }
    for document in rows(&uncommitted["answer"]["documents"]) {
        let path = document["path"].as_str().unwrap().to_string();
        let answer = steady(git_text_at(vault(), path.clone(), "HEAD".into()).unwrap());
        at.push(call(
            json!({ "relativePath": path, "commit": "HEAD" }),
            answer,
        ));
        documents.insert(path);
    }
    let mut histories = vec![whole];
    histories.extend(documents.iter().map(|path| history(Some(path))));
    vec![
        (
            "git_status",
            vec![call(json!({}), steady(git_status(vault()).unwrap()))],
        ),
        (
            "git_diff",
            vec![call(
                json!({ "includePatch": false }),
                steady(git_diff(vault(), Some(false)).unwrap()),
            )],
        ),
        ("git_history", histories),
        ("git_incoming", vec![call(json!({}), incoming)]),
        ("git_passages", all_passages),
        ("git_text_before", before),
        ("git_text_at", at),
    ]
}

#[test]
fn the_git_screens_stubs_serve_what_rust_answers() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/git-screen");
    for (command, calls) in recorded(&planted()) {
        let text = serde_json::to_string_pretty(&calls).unwrap() + "\n";
        assert!(!text.contains("never-sent"), "{command} sent a secret");
        let file = folder.join(format!("{command}.json"));
        if std::env::var_os("ATLAS_WRITE_GIT_SCREEN").is_some() {
            fs::create_dir_all(&folder).unwrap();
            fs::write(&file, &text).unwrap();
        }
        let kept = fs::read_to_string(&file).unwrap_or_default();
        assert!(
            kept == text,
            "{} is not what Rust answers: run this test with ATLAS_WRITE_GIT_SCREEN=1",
            file.display()
        );
    }
}
