//! A folder sent as bytes is held in memory and read as the same files on disk are: the same
//! lists after the open and after a batch, and nothing written to the computer.

#![allow(
    clippy::disallowed_methods,
    clippy::unwrap_used,
    reason = "a test file: it copies a sample to compare with, and a bad case should fail loudly"
)]

mod support;

use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use confined_files::{MEMORY_ROOT, VaultRoot};
use open_folder::{Cancellation, FolderMessage, OpenFolder, SentFile, SentFolder};
use support::{Taken, TestVault, WebView, batch};

/// Every file under `root`, hidden ones too, as a page sends them.
fn sent_files(root: &Path, at: &Path, files: &mut Vec<SentFile>) {
    for entry in fs::read_dir(at).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            sent_files(root, &path, files);
            continue;
        }
        let modified = fs::metadata(&path).unwrap().modified().unwrap();
        files.push(SentFile {
            relative_path: path
                .strip_prefix(root)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/"),
            mtime_ms: i64::try_from(modified.duration_since(UNIX_EPOCH).unwrap().as_millis())
                .unwrap(),
            bytes: Some(STANDARD.encode(fs::read(&path).unwrap())),
        });
    }
}

/// The open of a held folder, as `Opened` is of one on disk.
struct HeldOpen {
    folder: OpenFolder,
    webview: WebView,
}

impl HeldOpen {
    fn open(root: &VaultRoot) -> Self {
        let mut held = Self {
            folder: OpenFolder::new(root.clone(), 1),
            webview: WebView::new(1),
        };
        let mut messages = Vec::new();
        held.folder
            .open(&Cancellation::default(), &mut |message: FolderMessage| {
                messages.push(message);
            });
        held.take(&messages);
        held
    }

    fn change(&mut self, paths: &[&str]) {
        let mut messages = Vec::new();
        self.folder.apply(
            &batch(paths),
            &Cancellation::default(),
            &mut |message: FolderMessage| messages.push(message),
        );
        self.take(&messages);
    }

    fn take(&mut self, messages: &[FolderMessage]) {
        for message in messages {
            assert_eq!(self.webview.take(&support::json(message)), Taken::Applied);
        }
    }
}

#[test]
fn a_sent_folder_is_held_in_memory_and_read_as_the_same_files_on_disk() {
    let sample = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../samples/storefront")
        .canonicalize()
        .unwrap();
    let mut files = Vec::new();
    sent_files(&sample, &sample, &mut files);
    let on_disk = TestVault::empty();
    for file in &files {
        on_disk.write(
            &file.relative_path,
            STANDARD.decode(file.bytes.as_ref().unwrap()).unwrap(),
            u64::try_from(file.mtime_ms).unwrap(),
        );
    }
    let sent = SentFolder::new(&files).unwrap();
    assert!(sent.root().path().starts_with(MEMORY_ROOT));

    let mut disk = on_disk.open(1);
    let mut held = HeldOpen::open(sent.root());
    assert!(held.webview.is_ready);
    assert_eq!(held.webview.lists(), disk.webview.lists());

    let note = files
        .iter()
        .find(|file| file.relative_path.ends_with(".md") && file.relative_path.contains('/'))
        .unwrap()
        .relative_path
        .clone();
    let edited = "---\nkind: domain\ntitle: Edited in memory\n---\n\nA new body.\n";
    on_disk.write(&note, edited, 1_790_000_000_000);
    on_disk.write(
        "domains/added.md",
        "---\nkind: domain\ntitle: Added\n---\n",
        1_790_000_000_001,
    );
    sent.write(&[
        SentFile {
            relative_path: note.clone(),
            mtime_ms: 1_790_000_000_000,
            bytes: Some(STANDARD.encode(edited)),
        },
        SentFile {
            relative_path: "domains/added.md".into(),
            mtime_ms: 1_790_000_000_001,
            bytes: Some(STANDARD.encode("---\nkind: domain\ntitle: Added\n---\n")),
        },
    ])
    .unwrap();
    disk.change(&[&note, "domains/added.md"]);
    held.change(&[&note, "domains/added.md"]);
    assert_eq!(held.webview.lists(), disk.webview.lists());
    assert!(
        held.webview
            .lists()
            .to_string()
            .contains("Edited in memory")
    );

    on_disk.remove("domains/added.md");
    sent.write(&[SentFile {
        relative_path: "domains/added.md".into(),
        mtime_ms: 0,
        bytes: None,
    }])
    .unwrap();
    disk.change(&["domains/added.md"]);
    held.change(&["domains/added.md"]);
    assert_eq!(held.webview.lists(), disk.webview.lists());
}
