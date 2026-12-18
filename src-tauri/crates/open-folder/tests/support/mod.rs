//! A folder on disk to open, and a stand-in for the WebView that applies the messages an open
//! sends by the rules `message.rs` states.
#![allow(
    dead_code,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "a test's own folder, shared by several test binaries, none of which uses all of it"
)]

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use confined_files::VaultRoot;
use name_match::wire::PreparedSnapshot;
use open_folder::{Cancellation, FolderEvent, FolderMessage, OpenFolder, PathBatch, Receiver};
use serde_json::{Map, Value};

pub struct TestVault {
    // Held for its `Drop`, which removes the folder.
    _folder: tempfile::TempDir,
    pub root: PathBuf,
}

impl TestVault {
    pub fn empty() -> Self {
        let folder = tempfile::tempdir().expect("temp folder");
        let root = fs::canonicalize(folder.path())
            .expect("real path")
            .join("vault");
        fs::create_dir(&root).expect("vault folder");
        Self {
            _folder: folder,
            root,
        }
    }

    pub fn with(files: &[(&str, &str)]) -> Self {
        let vault = Self::empty();
        for (at, (path, text)) in (0..).zip(files) {
            vault.write(path, text, 1_750_000_000_000 + at);
        }
        vault
    }

    pub fn write(&self, path: &str, bytes: impl AsRef<[u8]>, mtime: u64) {
        let file = self.root.join(path);
        fs::create_dir_all(file.parent().expect("a parent")).expect("folders");
        fs::write(&file, bytes).expect("file");
        File::options()
            .write(true)
            .open(&file)
            .and_then(|file| file.set_modified(UNIX_EPOCH + Duration::from_millis(mtime)))
            .expect("mtime");
    }

    /// Removes the file, and each folder it leaves empty, as git does.
    pub fn remove(&self, path: &str) {
        fs::remove_file(self.root.join(path)).expect("file to remove");
        let mut folder = Path::new(path).parent();
        while let Some(at) = folder.filter(|at| !at.as_os_str().is_empty()) {
            if fs::remove_dir(self.root.join(at)).is_err() {
                break;
            }
            folder = at.parent();
        }
    }

    pub fn open(&self, open_id: u32) -> Opened {
        let mut opened = Opened::unread(self, open_id);
        opened
            .folder
            .open(&Cancellation::default(), &mut |message: FolderMessage| {
                opened.messages.push(message);
            });
        opened.receive();
        opened
    }

    /// Every list of the folder, read from nothing.
    pub fn cold(&self) -> Value {
        self.open(1).webview.lists()
    }
}

/// An open and the WebView it tells.
pub struct Opened {
    pub folder: OpenFolder,
    /// What the last call sent.
    pub messages: Vec<FolderMessage>,
    pub webview: WebView,
}

impl Opened {
    pub fn unread(vault: &TestVault, open_id: u32) -> Self {
        Self {
            folder: OpenFolder::new(VaultRoot::open(&vault.root).expect("root"), open_id),
            messages: Vec::new(),
            webview: WebView::new(open_id),
        }
    }

    /// Sends the batch; the WebView takes every message.
    pub fn change(&mut self, paths: &[&str]) -> &[FolderMessage] {
        self.apply(&batch(paths))
    }

    /// Sends a batch whose paths are not the whole story, as a watcher past its cap does.
    pub fn rescan(&mut self) -> &[FolderMessage] {
        self.apply(&PathBatch {
            paths: Vec::new(),
            rescan: true,
            ..PathBatch::default()
        })
    }

    fn apply(&mut self, batch: &PathBatch) -> &[FolderMessage] {
        self.messages.clear();
        self.folder.apply(
            batch,
            &Cancellation::default(),
            &mut |message: FolderMessage| {
                self.messages.push(message);
            },
        );
        self.receive();
        &self.messages
    }

    pub fn receive(&mut self) {
        for message in &self.messages {
            assert_eq!(
                self.webview.take(&json(message)),
                Taken::Applied,
                "a message in order applies"
            );
        }
    }

    pub fn types(&self) -> Vec<String> {
        self.messages
            .iter()
            .filter_map(|message| json(message).get("type")?.as_str().map(str::to_string))
            .collect()
    }
}

pub fn batch(paths: &[&str]) -> PathBatch {
    PathBatch {
        paths: paths.iter().map(ToString::to_string).collect(),
        rescan: false,
        ..PathBatch::default()
    }
}

/// Keeps what an open tells.
#[derive(Default)]
pub struct Told {
    pub messages: Vec<FolderMessage>,
    /// The names of each revision told.
    pub names: BTreeMap<u32, Arc<PreparedSnapshot>>,
}

impl Receiver for Told {
    fn message(&mut self, message: FolderMessage) {
        if matches!(message.event, FolderEvent::Changed(_) | FolderEvent::Ready) {
            assert!(
                self.names.contains_key(&message.revision),
                "names come before the page is on their revision"
            );
        }
        self.messages.push(message);
    }

    fn names(&mut self, revision: u32, names: &Arc<PreparedSnapshot>) {
        self.names.insert(revision, names.clone());
    }
}

pub fn json(message: &FolderMessage) -> Value {
    serde_json::from_str(&serde_json::to_string(message).expect("JSON")).expect("JSON")
}

#[derive(Debug, PartialEq, Eq)]
pub enum Taken {
    Applied,
    /// Of another open: dropped.
    AnotherOpen,
    /// Not the revision after the one held: the WebView asks for the folder again.
    Gap,
}

/// The lists as the WebView holds them, from the JSON alone.
pub struct WebView {
    open_id: u64,
    revision: u64,
    waiting: Vec<Value>,
    rows: BTreeMap<&'static str, Vec<Value>>,
    keyed: BTreeMap<&'static str, BTreeMap<String, Vec<Value>>>,
    census: Value,
    pub contents: Value,
    walk: Value,
    pub is_ready: bool,
    pub failed: Option<String>,
}

const LISTS: [&str; 6] = [
    "documents",
    "concepts",
    "relations",
    "projects",
    "sources",
    "images",
];
const KEYED_LISTS: [&str; 3] = ["tree", "backlinks", "tags"];

impl WebView {
    pub fn new(open_id: u32) -> Self {
        Self {
            open_id: open_id.into(),
            revision: 1,
            waiting: Vec::new(),
            rows: LISTS.map(|name| (name, Vec::new())).into(),
            keyed: KEYED_LISTS.map(|name| (name, BTreeMap::new())).into(),
            census: Value::Null,
            contents: Value::Null,
            walk: Value::Null,
            is_ready: false,
            failed: None,
        }
    }

    pub fn take(&mut self, message: &Value) -> Taken {
        if number(message, "openId") != self.open_id {
            return Taken::AnotherOpen;
        }
        let revision = number(message, "revision");
        let kind = message["type"].as_str().expect("type");
        let is_next = match kind {
            "changed" => self.is_ready && revision == self.revision + 1,
            "reset" => revision > self.revision,
            _ => revision == self.revision,
        };
        if !is_next {
            return Taken::Gap;
        }
        match kind {
            "progress" => {}
            "rows" | "changed" => {
                let part = usize::try_from(number(message, "part")).expect("part");
                assert_eq!(part, self.waiting.len() + 1, "parts come in order");
                self.waiting.push(message.clone());
                if number(message, "part") == number(message, "parts") {
                    self.apply_waiting();
                    self.revision = revision;
                }
            }
            "ready" => self.is_ready = true,
            "reset" => {
                *self = Self {
                    revision,
                    ..Self::new(u32::try_from(self.open_id).expect("open id"))
                };
            }
            "failed" => self.failed = message["error"].as_str().map(str::to_string),
            _ => panic!("an unknown message: {message}"),
        }
        Taken::Applied
    }

    fn apply_waiting(&mut self) {
        let parts = std::mem::take(&mut self.waiting);
        let rows = |part: &Value| part["rows"].as_array().cloned().unwrap_or_default();
        let items = |name: &str| -> Vec<Value> {
            parts
                .iter()
                .filter_map(|part| part[name].as_array())
                .flatten()
                .cloned()
                .collect()
        };
        for (name, list) in &mut self.rows {
            let splices = items(name);
            splice(
                list,
                splices
                    .iter()
                    .map(|splice| (splice, rows(splice)))
                    .collect(),
            );
        }
        for saved in items("saved") {
            let at = usize::try_from(saved[0].as_u64().expect("position")).expect("position");
            self.rows.get_mut("documents").expect("documents")[at]["mtime"] = saved[1].clone();
        }
        for (name, lists) in &mut self.keyed {
            let mut by_key: BTreeMap<String, Vec<Value>> = BTreeMap::new();
            for splice in items(name) {
                let key = splice["key"].as_str().expect("key").to_string();
                by_key.entry(key).or_default().push(splice);
            }
            for (key, splices) in by_key {
                let list = lists.entry(key.clone()).or_default();
                splice(
                    list,
                    splices
                        .iter()
                        .map(|splice| (splice, rows(splice)))
                        .collect(),
                );
                if list.is_empty() {
                    lists.remove(&key);
                }
            }
        }
        for part in &parts {
            if let Some(census) = part.get("census") {
                self.census = census.clone();
            }
            if let Some(contents) = part.get("contents") {
                self.contents = contents.clone();
            }
            if let Some(walk) = part.get("walk") {
                self.walk = walk.clone();
            }
        }
    }

    /// Every list, in the shape `scripts/open-folder/write-golden.mjs` records.
    pub fn lists(&self) -> Value {
        assert!(self.is_ready, "the folder was read whole");
        let mut lists = Map::new();
        for (name, list) in &self.rows {
            lists.insert((*name).into(), list.clone().into());
        }
        for (name, list) in &self.keyed {
            lists.insert((*name).into(), serde_json::to_value(list).expect("JSON"));
        }
        lists.insert("census".into(), self.census.clone());
        lists.insert("walk".into(), self.walk.clone());
        lists.into()
    }
}

fn number(value: &Value, key: &str) -> u64 {
    value[key].as_u64().expect("a number")
}

fn splice(list: &mut Vec<Value>, splices: Vec<(&Value, Vec<Value>)>) {
    let mut next = Vec::with_capacity(list.len());
    let mut held = 0;
    for (splice, rows) in splices {
        let position = usize::try_from(number(splice, "position")).expect("position");
        assert!(position >= held && position <= list.len(), "in order");
        next.extend_from_slice(&list[held..position]);
        held = position + usize::try_from(number(splice, "removed")).expect("removed");
        assert!(held <= list.len(), "only rows there are leave");
        next.extend(rows);
    }
    next.extend_from_slice(&list[held..]);
    *list = next;
}

/// JSON as `canonicalJson` of the golden writer prints it: keys in code unit order, numbers as
/// JavaScript writes them.
pub fn canonical_json(value: &Value) -> String {
    match value {
        Value::Number(number) => answer_format::number::text(number.as_f64().expect("a double")),
        Value::Array(items) => format!(
            "[{}]",
            items
                .iter()
                .map(canonical_json)
                .collect::<Vec<_>>()
                .join(",")
        ),
        Value::Object(members) => {
            let mut keys: Vec<&String> = members.keys().collect();
            answer_format::utf16::sort(&mut keys);
            let members: Vec<String> = keys
                .into_iter()
                .map(|key| {
                    format!(
                        "{}:{}",
                        Value::from(key.as_str()),
                        canonical_json(&members[key])
                    )
                })
                .collect();
            format!("{{{}}}", members.join(","))
        }
        other => other.to_string(),
    }
}

/// The first place two answers differ, with what each has there.
pub fn first_difference(expected: &Value, found: &Value, path: &str) -> Option<String> {
    match (expected, found) {
        (Value::Object(left), Value::Object(right)) => {
            let keys: std::collections::BTreeSet<&String> =
                left.keys().chain(right.keys()).collect();
            keys.into_iter().find_map(|key| {
                first_difference(
                    left.get(key).unwrap_or(&Value::Null),
                    right.get(key).unwrap_or(&Value::Null),
                    &format!("{path}.{key}"),
                )
            })
        }
        (Value::Array(left), Value::Array(right)) if left.len() == right.len() => left
            .iter()
            .zip(right)
            .enumerate()
            .find_map(|(at, (left, right))| {
                first_difference(left, right, &format!("{path}[{at}]"))
            }),
        _ if canonical_json(expected) == canonical_json(found) => None,
        _ => Some(format!(
            "{path}\n  expected {}\n  found    {}",
            short(expected),
            short(found)
        )),
    }
}

fn short(value: &Value) -> String {
    canonical_json(value).chars().take(700).collect()
}
