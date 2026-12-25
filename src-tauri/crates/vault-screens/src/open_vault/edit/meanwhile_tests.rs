//! Every edit the app's own code makes in an open folder, on generated notes, while another program
//! writes the same files at every point where it can. No line a person or an agent wrote may go unless
//! the edit was asked to change it.

#[path = "../../../../mcp-server/tests/support/odd_notes.rs"]
mod odd_notes;

use std::fs::OpenOptions;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

use tauri::async_runtime::block_on;

use super::protocol::{KeyUpdate, KeyValue};
use super::*;
use crate::organization::hand::{organization_add_document, organization_undo_hand_write};
use granted_vault::{AnotherWriter, vault_connectors_change, write_library_collections};

use odd_notes::{Files, Notes, files_in, lost_lines};

const NOTE: &str = "elements/search.md";
const REFERRER: &str = "capabilities/find.md";
const MOVED: &str = "elements/lookup.md";
const CONNECTORS: &str = ".ontology-atlas/connectors.json";
const COLLECTIONS: &str = ".ontology-atlas/library-collections.json";
const UIDS: [&str; 2] = [
    "0f1e2d3c-4b5a-4678-9abc-def012345678",
    "1f1e2d3c-4b5a-4678-9abc-def012345678",
];

/// What the app holds of the note when the person asks for the edit.
struct Asked {
    root: String,
    text: String,
    seen: EditOf,
}

struct Edit {
    name: &'static str,
    /// The files another program changes, each in a run of its own.
    others: &'static [&'static str],
    /// Whether the person asked for this line to change.
    asked: fn(&str, &Asked) -> bool,
    run: fn(&Asked) -> Result<String, String>,
}

fn set(key: &str, value: &str) -> KeyUpdate {
    KeyUpdate {
        key: key.into(),
        value: KeyValue::Text(value.into()),
    }
}

fn keys(asked: &Asked, updates: Vec<KeyUpdate>, referrers: bool) -> Result<String, String> {
    block_on(save_frontmatter(
        &HeldFolders::default(),
        asked.root.clone(),
        "elements/search".into(),
        updates,
        asked.seen,
        Some(referrers),
        None,
        None,
    ))
    .map(|reply| format!("{reply:?}"))
}

const EDITS: [Edit; 10] = [
    Edit {
        name: "a key",
        others: &[NOTE],
        asked: |line, _| line.starts_with("title:"),
        run: |asked| keys(asked, vec![set("title", "Find things")], false),
    },
    Edit {
        name: "the kind, with the notes that name it",
        others: &[NOTE, REFERRER],
        asked: |line, _| line.starts_with("kind:") || line.contains("elements/search"),
        run: |asked| keys(asked, vec![set("kind", "capability")], true),
    },
    Edit {
        name: "the name, with the notes that name it",
        others: &[NOTE, REFERRER, MOVED],
        asked: |line, _| line.contains("elements/search"),
        run: |asked| {
            block_on(save_rename(
                &HeldFolders::default(),
                asked.root.clone(),
                "elements/search".into(),
                "elements/lookup".into(),
                Vec::new(),
                asked.seen,
                Some(true),
            ))
            .map(|reply| format!("{reply:?}"))
        },
    },
    Edit {
        name: "the body",
        others: &[NOTE],
        asked: |line, asked| body_of(&asked.text).contains(line),
        run: |asked| {
            block_on(save_body(
                &HeldFolders::default(),
                asked.root.clone(),
                "elements/search".into(),
                "Written again.\n".into(),
                asked.text.clone(),
            ))
            .map(|reply| format!("{reply:?}"))
        },
    },
    Edit {
        name: "the whole text",
        others: &[NOTE],
        asked: |_, _| false,
        run: |asked| {
            let over = SaveOver::Text(asked.text.clone());
            let next = format!("{}\nOne line more.", asked.text);
            block_on(write_vault_text_file_checked(
                asked.root.clone(),
                NOTE.into(),
                next,
                over,
            ))
            .map_err(String::from)
            .map(|()| String::new())
        },
    },
    Edit {
        name: "a file made at a name",
        others: &[MOVED],
        asked: |_, _| false,
        run: |asked| {
            let made = write_vault_text_file_checked(
                asked.root.clone(),
                MOVED.into(),
                "# Made\n".into(),
                SaveOver::NewFile,
            );
            block_on(made).map_err(String::from).map(|()| String::new())
        },
    },
    Edit {
        name: "a note removed",
        others: &[NOTE],
        asked: |line, asked| asked.text.contains(line),
        run: |asked| {
            let over = SaveOver::Text(asked.text.clone());
            block_on(remove_vault_entry_checked(
                asked.root.clone(),
                NOTE.into(),
                over,
            ))
            .map_err(String::from)
            .map(|()| String::new())
        },
    },
    Edit {
        name: "the saved collections",
        others: &[COLLECTIONS],
        asked: |_, _| false,
        run: |asked| {
            let written = block_on(write_library_collections(
                asked.root.clone(),
                None,
                "{\"mine\": true}".into(),
            ))?;
            if written {
                Ok(String::new())
            } else {
                Err("another list is there".into())
            }
        },
    },
    Edit {
        name: "an attached server",
        others: &[CONNECTORS],
        asked: |_, _| false,
        run: |asked| {
            let request = serde_json::json!({ "change": {
                "kind": "save", "id": "c1", "name": "mine", "transport": "stdio", "args": [],
                "env": [], "headers": [], "enabled": false,
            } });
            let request = serde_json::from_value(request).map_err(|error| error.to_string())?;
            block_on(vault_connectors_change(
                Path::new(&asked.root).into(),
                request,
            ))
            .map(|_| String::new())
        },
    },
    Edit {
        name: "a document of the organization made and undone",
        others: &["organization/goals/fewer-refunds.md", NOTE],
        asked: |_, _| false,
        run: |asked| {
            let made = block_on(organization_add_document(
                asked.root.clone(),
                "goal".into(),
                "Fewer refunds".into(),
                "2026-12-19".into(),
            ))?;
            let receipt = serde_json::to_value(&made).map_err(|error| error.to_string())?;
            let receipt = serde_json::from_value(receipt["receipt"].clone())
                .map_err(|error| error.to_string())?;
            block_on(organization_undo_hand_write(asked.root.clone(), receipt))
                .map(|()| String::new())
        },
    },
];

fn body_of(text: &str) -> &str {
    text.rfind("# 제목").map_or("", |at| &text[at..])
}

/// When every file was last written as the person opened the note; another program writes later.
const OPENED: Duration = Duration::from_secs(1_790_000_000);

fn write(path: &Path, text: &str, seconds_later: u64) {
    std::fs::create_dir_all(path.parent().expect("a folder")).expect("folders");
    std::fs::write(path, text).expect("a file");
    let file = OpenOptions::new().write(true).open(path).expect("the file");
    file.set_modified(UNIX_EPOCH + OPENED + Duration::from_secs(seconds_later))
        .expect("a time");
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Other {
    /// Adds a line of its own, or makes the file.
    Writes,
    Removes,
}

/// Runs `edit` while another program does `other` to `name` at the point numbered `point`, and says
/// whether there was such a point.
fn while_another(edit: &Edit, name: &str, other: Other, point: usize, seed: u64) -> bool {
    let temp = tempfile::tempdir().expect("a folder");
    let root: PathBuf = confined_files::verbatim::canonicalize(temp.path()).expect("a real path");
    let mut notes = Notes::seeded(seed);
    let note = notes.note(
        UIDS[0],
        &["slug: elements/search", "kind: element", "title: Search"],
    );
    let referrer = notes.note(
        UIDS[1],
        &[
            "slug: capabilities/find",
            "kind: capability",
            "title: Find",
            "elements: [elements/search]",
        ],
    );
    write(&root.join(NOTE), &note, 0);
    write(&root.join(REFERRER), &referrer, 0);
    let held = files_in(&root);

    let left = Arc::new(Mutex::new(None));
    let agent = {
        let (path, left) = (root.join(name), Arc::clone(&left));
        let was_there = path.exists();
        AnotherWriter::at(&root, point, move || {
            let now = std::fs::read_to_string(&path).ok();
            let text = match (other, now) {
                // It changes what it reads, and does not bring back a file that has gone.
                (Other::Writes, Some(text)) => Some(notes.changed_by_another(&text)),
                (Other::Writes, None) if !was_there => {
                    Some(notes.note(UIDS[1], &["title: Theirs"]))
                }
                (Other::Removes, Some(_)) if was_there => None,
                _ => return,
            };
            match &text {
                // Within one tick of the clock that stamps files, the new text keeps the old time.
                Some(text) => write(&path, text, (seed % 2) * 10),
                None => std::fs::remove_file(&path).expect("removed"),
            }
            *left.lock().expect("no panic") = Some(text);
        })
    };
    let asked = Asked {
        root: root.to_string_lossy().into_owned(),
        text: note,
        seen: EditOf::SeenAt(1_790_000_000_000.0),
    };
    let answer = (edit.run)(&asked);
    let came = agent.came();
    let mut kept: Files = held;
    match left.lock().expect("no panic").take() {
        Some(Some(theirs)) => kept.insert(name.to_string(), theirs.into_bytes()),
        Some(None) => kept.remove(name),
        None => None,
    };
    let told = answer.as_ref().map_or(String::new(), Clone::clone);
    let lost = lost_lines(&kept, &files_in(&root), &told, &|line| {
        (edit.asked)(line, &asked)
    });
    assert!(
        lost.is_empty(),
        "{}, while another program {other:?} {name} at point {point} (seed {seed}): {lost:#?} went and the app answered {answer:?}",
        edit.name
    );
    if !came {
        assert!(
            answer.is_ok(),
            "{} alone (seed {seed}): {answer:?}",
            edit.name
        );
    }
    came
}

#[test]
fn no_edit_drops_a_line_another_program_wrote_meanwhile() {
    let mut seed = 0;
    for edit in &EDITS {
        for name in edit.others {
            for other in [Other::Writes, Other::Removes] {
                for _ in 0..3 {
                    let mut points = 0;
                    while while_another(edit, name, other, points, seed) {
                        points += 1;
                        seed += 1;
                    }
                    seed += 1;
                    assert!(
                        points > 0,
                        "{} reads and writes with nothing between",
                        edit.name
                    );
                }
            }
        }
    }
}
