//! A reopen takes the rows the last read kept while each note's file is as it was, and gives the
//! same folder as a read from nothing.

#![allow(
    clippy::disallowed_methods,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test file: it plants the cache it reads, and a bad case should fail loudly"
)]

mod support;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use confined_files::VaultRoot;
use open_folder::{
    Cancellation, FolderEvent, FolderMessage, Kept, KeptValue, Looked, OpenFolder, ROW_MAKERS,
    ROWS_NAMESPACE, RowStore, producer_name,
};
use support::TestVault;

/// `rows.sqlite` in memory: a value is handed back while its file has the size and time the
/// token named, as the app's store does by its stamp.
struct Store {
    root: PathBuf,
    namespace: String,
    kept: Mutex<HashMap<String, (String, String)>>,
    asked: Mutex<usize>,
}

impl Store {
    fn new(root: &Path) -> Arc<Self> {
        Arc::new(Self {
            root: root.to_path_buf(),
            namespace: ROWS_NAMESPACE.to_string(),
            kept: Mutex::default(),
            asked: Mutex::default(),
        })
    }

    fn stamp(&self, path: &str) -> String {
        fs::metadata(self.root.join(path))
            .map(|meta| format!("{}:{:?}", meta.len(), meta.modified().unwrap()))
            .unwrap_or_default()
    }

    fn retitle(&self, path: &str, title: &str) {
        let mut kept = self.kept.lock().unwrap();
        let (_, value) = kept.get_mut(path).unwrap();
        let mut row: serde_json::Value = serde_json::from_str(value).unwrap();
        row["title"] = title.into();
        *value = row.to_string();
    }
}

impl RowStore for Store {
    fn kept(&self) -> Kept {
        let paths: Vec<String> = self.kept.lock().unwrap().keys().cloned().collect();
        let looked = self.look_up(&paths);
        Kept {
            rows: paths.into_iter().zip(looked).collect(),
            deletions: Some(0),
        }
    }

    fn look_up(&self, paths: &[String]) -> Vec<Looked> {
        *self.asked.lock().unwrap() += 1;
        let kept = self.kept.lock().unwrap();
        paths
            .iter()
            .map(|path| {
                let stamp = self.stamp(path);
                match kept.get(path) {
                    Some((at, value)) if *at == stamp && self.namespace == ROWS_NAMESPACE => {
                        Looked::Hit(value.clone())
                    }
                    _ => Looked::Miss(stamp),
                }
            })
            .collect()
    }

    fn keep(&self, values: Vec<KeptValue>, retain: Option<Vec<String>>, _: i64) {
        let mut kept = self.kept.lock().unwrap();
        if let Some(retain) = retain {
            kept.retain(|path, _| retain.contains(path));
        }
        for value in values {
            if value.token == self.stamp(&value.path) {
                kept.insert(value.path, (value.token, value.value));
            }
        }
    }
}

fn opened(root: &Path, store: Option<&Arc<Store>>) -> OpenFolder {
    let mut folder = OpenFolder::new(VaultRoot::open(root).unwrap(), 1);
    if let Some(store) = store {
        folder = folder.with_row_store(Arc::clone(store) as Arc<dyn RowStore>);
    }
    let mut is_ready = false;
    folder.open(&Cancellation::default(), &mut |message: FolderMessage| {
        is_ready |= matches!(message.event, FolderEvent::Ready);
    });
    assert!(is_ready);
    folder
}

fn repository(path: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(path)
        .canonicalize()
        .unwrap()
}

#[test]
fn a_reopen_from_kept_rows_holds_what_a_read_from_nothing_holds() {
    for path in [
        "samples/storefront",
        "docs/ontology",
        "templates/starter-vault/ko",
    ] {
        let root = repository(path);
        let store = Store::new(&root);
        let mut cold = opened(&root, None);
        opened(&root, Some(&store));
        let kept_rows = store.kept.lock().unwrap().len();
        assert!(
            kept_rows * 10 >= cold.notes().len() * 9,
            "{path}: only {kept_rows} of {} rows were kept",
            cold.notes().len()
        );
        let asked = *store.asked.lock().unwrap();
        let mut reopened = opened(&root, Some(&store));
        assert_eq!(*store.asked.lock().unwrap(), asked + 1);
        assert_eq!(reopened.notes(), cold.notes(), "{path}");
        let graph = |folder: &mut OpenFolder| {
            format!(
                "{:?}",
                folder
                    .agent_graph()
                    .map(|graph| graph.graph_hash().to_string())
            )
        };
        assert_eq!(
            graph(&mut reopened),
            graph(&mut cold),
            "{path}: the agent's graph"
        );
    }
}

fn shop() -> TestVault {
    TestVault::with(&[
        (
            "domains/orders.md",
            "---\nkind: domain\ntitle: Orders\nscore: 0.1\nowner: { team: core, size: 3 }\n---\n\nOrders a shop takes.\n",
        ),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\ndomain: domains/orders\n---\n\nTakes money.\n",
        ),
    ])
}

fn title_of(folder: &OpenFolder) -> String {
    folder
        .notes()
        .iter()
        .find(|note| &*note.path == "capabilities/pay.md")
        .unwrap()
        .title
        .to_string()
}

#[test]
fn a_kept_row_is_taken_while_its_file_is_unchanged_and_read_again_once_it_changes() {
    let vault = shop();
    let store = Store::new(&vault.root);
    opened(&vault.root, Some(&store));
    store.retitle("capabilities/pay.md", "Kept, not read");
    assert_eq!(
        title_of(&opened(&vault.root, Some(&store))),
        "Kept, not read"
    );

    vault.write(
        "capabilities/pay.md",
        "---\nkind: capability\ntitle: Pay now\n---\n\nTakes money.\n",
        1_760_000_000_000,
    );
    assert_eq!(title_of(&opened(&vault.root, Some(&store))), "Pay now");
    vault.remove("domains/orders.md");
    opened(&vault.root, Some(&store));
    assert!(
        !store.kept.lock().unwrap().contains_key("domains/orders.md"),
        "a note gone from a complete walk leaves the store"
    );
}

#[test]
fn a_kept_value_this_code_cannot_read_is_read_from_the_file() {
    let vault = shop();
    let store = Store::new(&vault.root);
    let cold = opened(&vault.root, None);
    opened(&vault.root, Some(&store));
    for (_, value) in store.kept.lock().unwrap().values_mut() {
        *value = "not a row".into();
    }
    assert_eq!(opened(&vault.root, Some(&store)).notes(), cold.notes());
    let mut kept = store.kept.lock().unwrap();
    let (_, value) = kept.get_mut("capabilities/pay.md").unwrap();
    *value = value.replace("capabilities/pay.md", "capabilities/other.md");
    drop(kept);
    assert_eq!(
        title_of(&opened(&vault.root, Some(&store))),
        "Pay",
        "a row of another path"
    );
}

/// Changing one byte of a row maker's source, or the lockfile, names other code.
#[test]
fn one_changed_byte_of_a_row_maker_gives_the_rows_another_producer() {
    let crates = tempfile::tempdir().unwrap();
    for folder in ROW_MAKERS {
        fs::create_dir_all(crates.path().join(folder).join("deep")).unwrap();
        fs::write(crates.path().join(folder).join("lib.rs"), "pub fn a() {}\n").unwrap();
        fs::write(crates.path().join(folder).join("deep/b.rs"), "fn b() {}\n").unwrap();
    }
    let lock = crates.path().join("Cargo.lock");
    fs::write(&lock, "version = 4\n").unwrap();
    let name = || producer_name(crates.path(), &ROW_MAKERS, &lock).unwrap();
    let first = name();
    assert_eq!(first, name(), "the same sources give the same name");
    assert_eq!(first.len(), 32);

    let parser = crates.path().join("vault-document/src/deep/b.rs");
    fs::write(&parser, "fn c() {}\n").unwrap();
    let changed = name();
    assert_ne!(changed, first);
    fs::write(&lock, "version = 5\n").unwrap();
    assert_ne!(name(), changed);
    assert_eq!(
        ROWS_NAMESPACE.len(),
        "open-folder/".len() + 32,
        "the build names the rows' producer"
    );
}

/// Whether a person's approval still describes its note is judged on the note's text, and neither
/// the page nor the index file is given that verdict: the page's copy of a row has no field for it,
/// the kept rows have none either, and a reopen reads a note whose approval is bound to its text
/// again and judges it as a read from nothing does.
#[test]
fn a_review_verdict_reaches_neither_the_page_nor_the_index_file() {
    let root = repository("samples/storefront");
    let store = Store::new(&root);
    let cold = opened(&root, None);
    opened(&root, Some(&store));
    for note in cold.notes() {
        let page = serde_json::to_value(&**note).unwrap();
        assert!(page.get("review").is_none(), "{}", note.path);
    }
    let kept = store.kept.lock().unwrap().clone();
    for (_, value) in kept.values() {
        assert!(!value.contains("review_current") && !value.contains("\"review\""));
    }
    let reopened = opened(&root, Some(&store));
    assert_eq!(reopened.notes(), cold.notes());
}
