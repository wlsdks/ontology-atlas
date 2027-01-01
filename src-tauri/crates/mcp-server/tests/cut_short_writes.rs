//! What a vault holds after a write tool was cut short at any one of its file operations, or was
//! answered and asked again. Every case stops or fails operation 0, 1, 2 and on until the call has
//! none left (`confined_files::fault_points`, `ATLAS_TEST_FAULT`), in a program of its own: a death is
//! that program's real end, and what comes next is another program over the same folder.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant and read the files a write leaves"
)]

mod support;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use support::{INITIALIZED, answer_id, call, initialize, run_to_end};

const CORE: &str = "---\nuid: 11111111-1111-4111-8111-111111111111\nslug: domains/core\nkind: domain\ntitle: Core\n---\n\nThe core.\n";
const OLD: &str = "---\nuid: 22222222-2222-4222-8222-222222222222\nslug: capabilities/old\nkind: capability\ntitle: Old\ndomain: domains/core\npath: src/old.rs\n---\n\nThe person's words about the old one.\n";
const USER: &str = "---\nuid: 33333333-3333-4333-8333-333333333333\nslug: capabilities/user\nkind: capability\ntitle: User\ndomain: domains/core\ndepends_on: [capabilities/old]\nrelation_notes:\n  capabilities/old: it reads what the old one writes\n---\n\nSee [[capabilities/old]].\n";
const READER: &str = "---\nuid: 44444444-4444-4444-8444-444444444444\nslug: capabilities/reader\nkind: capability\ntitle: Reader\ndomain: domains/core\npath: src/reader.rs\nrelates: [capabilities/old]\n---\n\nReads on.\n";

type Folder = BTreeMap<String, String>;

const LANES: usize = 3;

struct Vault {
    _dir: tempfile::TempDir,
    root: PathBuf,
}

/// What one program over the vault did with one call.
struct Answered {
    /// The operation the planted fault met, as the program said it.
    met: Option<String>,
    /// `None` when the program died before it answered.
    answer: Option<(bool, Value)>,
}

impl Vault {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("vault");
        let root = std::fs::canonicalize(dir.path()).expect("vault");
        for (slug, text) in [
            ("domains/core", CORE),
            ("capabilities/old", OLD),
            ("capabilities/user", USER),
            ("capabilities/reader", READER),
        ] {
            let path = root.join(format!("{slug}.md"));
            std::fs::create_dir_all(path.parent().expect("folder")).expect("folder");
            std::fs::write(path, text).expect("plant");
        }
        Self { _dir: dir, root }
    }

    fn call(&self, tool: &str, arguments: &Value, fault: Option<&str>) -> Answered {
        let root = self.root.to_string_lossy();
        let planted = fault.map_or_default(|fault| format!("{fault}:{root}"));
        let mut environment = vec![("OATLAS_VAULT", root.as_ref())];
        if !planted.is_empty() {
            environment.push(("ATLAS_TEST_FAULT", planted.as_str()));
        }
        let input = [
            initialize("2025-06-18"),
            INITIALIZED.to_string(),
            call(2, tool, &arguments.to_string()),
        ]
        .concat();
        let run = run_to_end(&environment, input.as_bytes());
        let met = run
            .stderr
            .lines()
            .find_map(|line| line.strip_prefix("[planted fault] "))
            .map(|line| line.replace(root.as_ref(), ""));
        let answer = run
            .lines
            .iter()
            .find(|line| answer_id(line).as_deref() == Some("2"))
            .map(|line| {
                let message: Value = serde_json::from_str(line).expect("json");
                (
                    message.pointer("/result/isError") == Some(&Value::Bool(true)),
                    message.pointer("/result").cloned().expect("a result"),
                )
            });
        Answered { met, answer }
    }

    /// The notes of the vault, less the server's own folder and a write's temporary file. A minted
    /// `uid:` reads the same in every run.
    fn notes(&self) -> Folder {
        let mut found = Folder::new();
        collect(&self.root, &self.root, &mut found);
        found
    }
}

fn collect(root: &Path, folder: &Path, found: &mut Folder) {
    for entry in std::fs::read_dir(folder).expect("list").flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            collect(root, &path, found);
            continue;
        }
        let relative = path
            .strip_prefix(root)
            .expect("below")
            .to_string_lossy()
            .replace('\\', "/");
        let planted = matches!(
            relative.as_str(),
            "domains/core.md"
                | "capabilities/old.md"
                | "capabilities/user.md"
                | "capabilities/reader.md"
        );
        let text = std::fs::read_to_string(&path).expect("read");
        let text: Vec<String> = text
            .split_inclusive('\n')
            .map(|line| {
                if !planted && line.starts_with("uid:") && !line.contains("22222222") {
                    "uid: minted\n".to_string()
                } else {
                    line.to_string()
                }
            })
            .collect();
        found.insert(relative, text.concat());
    }
}

fn revision(text: &str) -> String {
    Sha256::digest(text.as_bytes())
        .iter()
        .take(8)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// The files of `folder` that hold neither what they held before the call nor what it writes.
fn torn<'a>(folder: &'a Folder, before: &'a Folder, after: &'a Folder) -> Vec<&'a String> {
    folder
        .keys()
        .chain(before.keys())
        .chain(after.keys())
        .filter(|name| {
            let held = folder.get(*name);
            held != before.get(*name) && held != after.get(*name)
        })
        .collect()
}

/// What an agent sends after the same call was refused, as the refusal says to.
type AsTold = fn(&Folder) -> Value;

/// Cuts `tool` short everywhere, then asks the same again as an agent that got no answer does.
/// Where the second call is refused, `as_told` is the call its refusal asks for, which finishes.
fn cut_short_everywhere(tool: &str, arguments: &Value, as_told: Option<AsTold>) {
    let before = Vault::new().notes();
    let whole = Vault::new();
    let done = whole.call(tool, arguments, None);
    let (failed, answer) = done.answer.expect("the uncut call answers");
    assert!(!failed, "{answer}");
    let after = whole.notes();
    assert_ne!(before, after, "the call changes the vault");
    // Answered, and the answer lost: the same call again, over the finished write.
    whole.call(tool, arguments, None);
    assert_eq!(whole.notes(), after, "{tool} asked again after it was done");

    let cut_at = |fault: &str, at: usize| -> Option<Vec<String>> {
        let mut wrong = Vec::new();
        let vault = Vault::new();
        let cut = vault.call(tool, arguments, Some(&format!("{fault}:{at}")));
        let case = format!("{fault} at {at} ({})", cut.met?);
        let folder = vault.notes();
        for name in torn(&folder, &before, &after) {
            wrong.push(format!("{case}: {name} is torn"));
        }
        if let Some((failed, answer)) = &cut.answer {
            let untrue = untrue(*failed, answer, &folder, &before, &after);
            wrong.extend(untrue.map(|untrue| format!("{case}: {untrue}")));
        }
        if fault != "dies" && folder == before {
            return Some(wrong);
        }
        let mut again = vault.call(tool, arguments, None);
        if vault.notes() != after
            && let Some(as_told) = as_told
        {
            if vault.notes() != folder {
                wrong.push(format!("{case}: the refused second call changed a file"));
            }
            again = vault.call(tool, &as_told(&folder), None);
        }
        if vault.notes() != after {
            wrong.push(format!(
                "{case}: asked again, still not done: {:?}; told {}",
                changed(&vault.notes(), &after),
                again.answer.unwrap_or_default().1
            ));
        }
        Some(wrong)
    };
    let found: Vec<Vec<String>> = std::thread::scope(|scope| {
        let cut_at = &cut_at;
        // Most of a case is waiting for a program to start, so each fault runs on several threads.
        let running: Vec<_> = ["dies", "fails", "disk-full"]
            .into_iter()
            .flat_map(|fault| (0..LANES).map(move |first| (fault, first)))
            .map(|(fault, first)| {
                scope.spawn(move || {
                    (first..)
                        .step_by(LANES)
                        .map_while(|at| cut_at(fault, at))
                        .collect()
                })
            })
            .collect();
        running
            .into_iter()
            .flat_map(|thread| {
                thread
                    .join()
                    .unwrap_or_else(|_| vec![vec!["a case stopped".to_string()]])
            })
            .collect()
    });
    let wrong = found.concat();
    assert!(!found.is_empty(), "no case ran");
    assert!(
        wrong.is_empty(),
        "{tool}: {} findings in {} cases:\n{}",
        wrong.len(),
        found.len(),
        wrong.join("\n")
    );
}

fn changed(folder: &Folder, wanted: &Folder) -> Vec<String> {
    torn(folder, wanted, wanted).into_iter().cloned().collect()
}

/// What the answer says that the folder does not bear out.
fn untrue(
    failed: bool,
    answer: &Value,
    folder: &Folder,
    before: &Folder,
    after: &Folder,
) -> Option<String> {
    let rows = ["concepts", "relations"]
        .iter()
        .find_map(|key| answer.pointer(&format!("/structuredContent/{key}")))
        .and_then(Value::as_array);
    if let Some(rows) = rows {
        return rows.iter().find_map(|row| {
            let slug = row
                .get("slug")
                .or_else(|| row.get("from"))
                .and_then(Value::as_str)?;
            let name = format!("{slug}.md");
            let wanted = if row.get("ok") == Some(&Value::Bool(true)) {
                after
            } else {
                before
            };
            (folder.get(&name) != wanted.get(&name))
                .then(|| format!("the row of {slug} says {row}"))
        });
    }
    let wanted = if failed { before } else { after };
    (folder != wanted).then(|| format!("told {answer} over {:?}", changed(folder, wanted)))
}

#[test]
fn add_concepts_cut_short() {
    cut_short_everywhere(
        "add_concepts",
        &json!({"concepts": [
            {"slug": "elements/first", "kind": "element", "title": "First", "domain": "domains/core"},
            {"slug": "elements/second", "kind": "element", "title": "Second", "domain": "domains/core"},
        ]}),
        None,
    );
}

#[test]
fn add_relations_cut_short() {
    cut_short_everywhere(
        "add_relations",
        &json!({"relations": [
            {"from": "capabilities/reader", "to": "capabilities/user", "type": "depends_on", "why": "it shows what the user one makes"},
            {"from": "capabilities/old", "to": "capabilities/reader", "type": "relates"},
        ]}),
        None,
    );
}

fn patches(old: &str, user: &str) -> Value {
    json!({"patches": [
        {"slug": "capabilities/old", "frontmatter": {"title": "Older"}, "body": "Other words.\n", "expected_revision": revision(old)},
        {"slug": "capabilities/user", "frontmatter": {"title": "Consumer"}, "expected_revision": revision(user)},
    ]})
}

/// A death between the two renames leaves the first patch written, so the same call is refused for its
/// first revision and says to send the patches again with the revisions a read returns.
#[test]
fn patch_concept_cut_short() {
    cut_short_everywhere(
        "patch_concept",
        &patches(OLD, USER),
        Some(|folder| {
            let held = |slug: &str| folder.get(&format!("{slug}.md")).expect("the note");
            patches(held("capabilities/old"), held("capabilities/user"))
        }),
    );
}

/// A death after the new file took its name leaves the node under both names, so the same call is
/// refused and says to pass `overwrite`, which needs the revision of the file it replaces.
#[test]
fn rename_concept_cut_short() {
    let arguments =
        json!({"oldSlug": "capabilities/old", "newSlug": "capabilities/new", "confirm": true});
    cut_short_everywhere(
        "rename_concept",
        &arguments,
        Some(|folder| {
            let new = folder.get("capabilities/new.md").expect("the new file");
            json!({"oldSlug": "capabilities/old", "newSlug": "capabilities/new", "confirm": true,
                "overwrite": true, "expected_target_revision": revision(new)})
        }),
    );
}

#[test]
fn merge_concepts_cut_short() {
    cut_short_everywhere(
        "merge_concepts",
        &json!({"fromSlug": "capabilities/old", "intoSlug": "capabilities/reader", "confirm": true,
            "expected_revision": revision(OLD)}),
        None,
    );
}

/// With `force`, over a node others point at: they dangle, as asked, and no file but its own moves.
#[test]
fn delete_concept_cut_short() {
    cut_short_everywhere(
        "delete_concept",
        &json!({"slug": "capabilities/old", "confirm": true, "force": true, "expected_revision": revision(OLD)}),
        None,
    );
}
