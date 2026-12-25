//! The words a row of the history counts, by the rule of `shown-changes` (`passages.rs`).

use std::fs;

use shown_changes::passages::versions::MAX_DOCUMENT_BYTES;
use shown_changes::test_support::Scratch;

/// A folder in `docs/` of a scratch repository.
struct Folder {
    scratch: Scratch,
    vault: String,
}

impl Folder {
    fn new(name: &str) -> Self {
        let scratch = Scratch::new(name);
        fs::create_dir_all(scratch.work.join("docs")).unwrap();
        let vault = scratch.work.join("docs").to_string_lossy().into_owned();
        Self { scratch, vault }
    }

    fn write(&self, path: &str, text: &str) {
        let file = self.scratch.work.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    fn commit_all(&self, message: &str) -> String {
        self.scratch.git(&["add", "--all"]);
        self.scratch.git(&["commit", "-qm", message]);
        self.scratch.git(&["rev-parse", "HEAD"])
    }
}

const ORDER: &str = "---\nuid: u-1\nslug: capabilities/order\nkind: capability\ntitle: Place an order\n---\n\nA person places an order and pays for it with a card.\n\n## Includes\n\n- The basket.\n- The receipt.\n";

#[test]
fn a_rename_is_no_rewrite() {
    let folder = Folder::new("passages-rename");
    folder.write("docs/order.md", ORDER);
    folder.commit_all("first");
    folder
        .scratch
        .git(&["mv", "docs/order.md", "docs/purchase.md"]);
    folder.write("docs/purchase.md", &ORDER.replace("basket", "cart"));
    folder.commit_all("second");
    assert_eq!(read_rows(&folder)[0], r#"{"added":1,"removed":1}"#);
}

#[test]
fn a_commit_this_computer_holds_no_parent_of_is_not_read_as_all_new() {
    let folder = Folder::new("passages-shallow");
    folder.write("docs/a.md", "First.\n");
    folder.commit_all("first");
    folder.write("docs/a.md", "First. Second.\n");
    let head = folder.commit_all("second");
    fs::write(
        folder.scratch.work.join(".git/shallow"),
        format!("{head}\n"),
    )
    .unwrap();
    assert_eq!(read_rows(&folder), ["null"]);
}

/// A bar that leaves a document out would be read as a small change.
#[test]
fn a_commit_with_a_document_that_is_not_read_has_no_count() {
    let folder = Folder::new("passages-unread");
    folder.write("docs/credentials/server.md", "The password is hunter2.\n");
    folder.write("docs/plain.md", "Nothing here.\n");
    folder.commit_all("first");
    folder
        .scratch
        .git(&["mv", "docs/credentials/server.md", "docs/server.md"]);
    folder.commit_all("second");
    folder.scratch.git(&["rm", "-q", "docs/server.md"]);
    folder.commit_all("third");
    let huge = usize::try_from(MAX_DOCUMENT_BYTES).unwrap() / 5 + 1;
    folder.write("docs/huge.md", &"word ".repeat(huge));
    folder.commit_all("fourth");
    let rows = read_rows(&folder);
    assert_eq!(rows[0], "null", "too large");
    assert_eq!(rows[2..], ["null", "null"]);
}

/// The words of each history row.
fn read_rows(folder: &Folder) -> Vec<String> {
    let rows = super::git_history(folder.vault.clone(), Some(20), None).unwrap();
    serde_json::to_value(rows)
        .unwrap()
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["words"].to_string())
        .collect()
}
