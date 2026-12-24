//! The recorded answers in `tests/fixtures/git-screen/` for Discard, Put back and the held list, in
//! the order they were asked. `ATLAS_WRITE_GIT_SCREEN=1` rewrites them. A stamp, a number and a time
//! differ from run to run, so the record has a steady word in their place.

use std::collections::BTreeMap;

use super::*;
use crate::git::held_text::git_held_text;
use crate::git::test_support::presses::git_held_texts;

const COMMANDS: [&str; 6] = [
    "git_discard",
    "git_discard_ask",
    "git_held_text",
    "git_held_texts",
    "git_put_back",
    "git_show_trashed",
];

/// The calls of one repository, whose held texts are numbered from 1.
struct Recorder {
    calls: BTreeMap<&'static str, Vec<Value>>,
    numbers: Vec<u64>,
}

impl Recorder {
    fn note(&mut self, command: &'static str, state: &str, args: &Value, answer: &Value) {
        let mut call = json!({ "state": state, "args": args, "answer": answer });
        self.steady(&mut call);
        self.calls.entry(command).or_default().push(call);
    }

    /// Numbers in the order they are first seen.
    fn steady(&mut self, value: &mut Value) {
        match value {
            Value::Object(fields) => {
                for (name, field) in fields {
                    match (name.as_str(), field.as_u64()) {
                        ("takenAt", _) => *field = json!(1_798_000_000_000_u64),
                        ("trashed", Some(_)) => *field = json!(1),
                        ("putBack", Some(number)) => {
                            let known = self.numbers.iter().position(|known| *known == number);
                            let at = known.unwrap_or_else(|| {
                                self.numbers.push(number);
                                self.numbers.len() - 1
                            });
                            *field = json!(at + 1);
                        }
                        _ => self.steady(field),
                    }
                }
            }
            Value::Array(items) => items.iter_mut().for_each(|item| self.steady(item)),
            _ => {}
        }
    }

    /// Every command that names a repository, where there is none.
    fn asks_outside(&mut self) {
        let folder = crate::test_folder::TestFolder::plain("record-outside");
        let vault = || folder.to_string_lossy().into_owned();
        let (path, stamp) = (String::from("a.txt"), String::from("any"));
        let question = git_discard_ask(vault(), path.clone(), None, stamp.clone());
        let answer = git_discard(vault(), path, None, stamp, true, None);
        for (command, answer) in [
            ("git_discard", json!(answer.unwrap())),
            ("git_discard_ask", json!(question.unwrap())),
            ("git_held_text", json!(git_held_text(vault(), 1).unwrap())),
            ("git_held_texts", json!(git_held_texts(vault()).unwrap())),
            ("git_put_back", json!(git_put_back(vault(), 1).unwrap())),
        ] {
            self.note(command, "outside a repository", &json!({}), &answer);
        }
    }

    /// Answers what was asked with, and the question.
    fn ask(&mut self, planted: &Planted, state: &str, path: &str) -> (Asked, Value) {
        let asked = planted.asked(path);
        let question = git_discard_ask(
            planted.vault(),
            path.into(),
            asked.old_path.clone(),
            asked.stamp.clone(),
        );
        let question = json!(question.unwrap());
        self.note("git_discard_ask", state, &steady_args(&asked), &question);
        (asked, question)
    }

    /// The question and the press after it; answers the press.
    fn press(&mut self, planted: &Planted, state: &str, path: &str) -> Value {
        let (asked, question) = self.ask(planted, state, path);
        let mut args = steady_args(&asked);
        let held = question["held"] == true;
        args["held"] = json!(held);
        args["instead"] = question["instead"].clone();
        let instead = (question["instead"] == "trash").then_some(Instead::Trash);
        let answer = git_discard(
            planted.vault(),
            asked.path,
            asked.old_path,
            asked.stamp,
            held,
            instead,
        );
        let answer = json!(answer.unwrap());
        let mut told = answer.clone();
        if let Some(file) = told["file"].as_str() {
            told["file"] = json!(file.replace(&planted.vault(), "/work/shop"));
        }
        self.note("git_discard", state, &args, &told);
        answer
    }

    fn lists(&mut self, planted: &Planted, state: &str) -> Value {
        let answer = json!(git_held_texts(planted.vault()).unwrap());
        self.note("git_held_texts", state, &json!({}), &answer);
        answer
    }

    fn copies(&mut self, planted: &Planted, state: &str, number: &Value) {
        let answer = git_held_text(planted.vault(), number_of(number)).unwrap();
        let args = json!({ "putBack": number });
        self.note("git_held_text", state, &args, &json!(answer));
    }

    fn puts_back(&mut self, planted: &Planted, state: &str, number: &Value) {
        let answer = planted.put_back(number_of(number));
        self.note(
            "git_put_back",
            state,
            &json!({ "putBack": number }),
            &answer,
        );
    }
}

fn steady_args(asked: &Asked) -> Value {
    let stamp = format!("stamp of {}", asked.path);
    json!({ "path": asked.path, "oldPath": asked.old_path, "stamp": stamp })
}

fn number_of(value: &Value) -> u32 {
    u32::try_from(value.as_u64().unwrap()).unwrap()
}

fn shop() -> Planted {
    let ship = numbered(12);
    let planted = repository(&[
        ("map/orders.md", "# Orders\n\nThe basket.\n"),
        ("src/app.ts", &numbered(30)),
        ("src/gone.ts", "one\n"),
        ("src/partly.ts", "one\n"),
        ("map/old-name.md", &ship),
        (".env", "TOKEN=\n"),
        ("large.txt", "one\n"),
        ("place", "one\n"),
    ]);
    planted.write("map/orders.md", "# Orders\n\nThe basket, by day.\n");
    let app = numbered(30).replace("line 3\n", "line three\n");
    planted.write("src/app.ts", app.replace("line 25\n", ""));
    planted.remove("src/gone.ts");
    planted.write("src/partly.ts", "two\n");
    planted.git(&["add", "src/partly.ts"]);
    planted.write("src/partly.ts", "three\n");
    planted.git(&["mv", "map/old-name.md", "map/new-name.md"]);
    planted.write(".env", "TOKEN=never-sent\n");
    planted.write("map/new.md", "# New\n");
    planted.nested("tools/worktree");
    too_much(&planted, "large.txt");
    planted.remove("place");
    planted.write("place/in-the-way.txt", "one\n");
    planted
}

fn recorded() -> BTreeMap<&'static str, Vec<Value>> {
    let mut record = Recorder {
        calls: BTreeMap::new(),
        numbers: Vec::new(),
    };
    record.asks_outside();
    let shop = shop();
    record.lists(&shop, "nothing discarded");
    let edited = record.press(&shop, "changed", "src/app.ts");
    let deleted = record.press(&shop, "deleted", "src/gone.ts");
    let secret = record.press(&shop, "secret", ".env");
    let document = record.press(&shop, "changed", "map/orders.md");
    record.press(&shop, "no room to hold it", "large.txt");
    record.press(&shop, "refused", "src/partly.ts");
    record.press(&shop, "refused", "tools/worktree");
    record.press(&shop, "refused", "place");
    record.lists(&shop, "four discarded");
    record.copies(&shop, "discarded", &edited["putBack"]);
    record.copies(&shop, "secret", &secret["putBack"]);
    record.puts_back(&shop, "discarded", &edited["putBack"]);
    record.puts_back(&shop, "put back already", &edited["putBack"]);
    record.puts_back(&shop, "deleted before", &deleted["putBack"]);
    shop.write("map/orders.md", "# Orders\n\nNewer.\n");
    shop.write(".env", "TOKEN=never-sent-either\n");
    record.puts_back(&shop, "changed since", &document["putBack"]);
    record.puts_back(&shop, "secret changed since", &secret["putBack"]);
    install(StandIn::Refuses);
    record.press(&shop, "the Trash refuses", "map/new.md");
    install(StandIn::Missing);
    record.press(&shop, "no Trash here", "map/new.md");
    too_much(&shop, "large.txt");
    record.ask(&shop, "no Trash here and no room", "large.txt");
    install(StandIn::Folder(shop.beside("trash")));
    shop.write(".git/index.lock", "");
    record.press(&shop, "another Git holds the lock", "map/new.md");
    shop.remove(".git/index.lock");
    record.press(&shop, "new", "map/new.md");
    record.press(&shop, "renamed", "map/new-name.md");
    record.note(
        "git_show_trashed",
        "in the Trash",
        &json!({ "trashed": 1 }),
        &Value::Null,
    );
    record.calls
}

#[test]
fn the_page_is_given_what_rust_answers() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/git-screen");
    let calls = recorded();
    assert_eq!(calls.keys().copied().collect::<Vec<_>>(), COMMANDS);
    for (command, calls) in calls {
        let text = serde_json::to_string_pretty(&calls).unwrap() + "\n";
        assert!(!text.contains("never-sent"), "{command} sent a secret");
        let file = folder.join(format!("{command}.json"));
        if std::env::var_os("ATLAS_WRITE_GIT_SCREEN").is_some() {
            fs::write(&file, &text).unwrap();
        }
        let kept = fs::read_to_string(&file).unwrap_or_default();
        assert!(
            kept == text,
            "{} is not what Rust answers: \
                run ATLAS_WRITE_GIT_SCREEN=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib git::discard",
            file.display()
        );
    }
}
