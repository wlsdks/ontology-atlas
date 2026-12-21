//! An edit another program makes while a call is writing, planted by a test. The test build reads
//! the folder `ATLAS_TEST_PLANTED_EDITS` names for an order: `before-entry-<n>` is followed before a
//! plan applies its entry `n`, `after-check-<n>` between that entry's check and its write, and
//! `after-commit` when the plan is applied and the answer is not made yet. An order says where to
//! write (its first line) and what (the rest), once. The shipped program has no such feature, so no environment variable reaches its writes.
//!
//! One order is read rather than followed: `vault-read` names a note, and the next whole-vault read
//! of a write meets that note as an editor saving it while it is read. An `after-commit` order that
//! writes this one makes the first read after a landed write the one that meets it.

#![expect(
    clippy::disallowed_methods,
    reason = "a test build writes the file another program would"
)]

use std::path::Path;

use confined_files::fault_points::{Operation, perform};

const FOLDER_VARIABLE: &str = "ATLAS_TEST_PLANTED_EDITS";

pub fn before_entry(index: usize) {
    follow(&format!("before-entry-{index}"));
}

pub fn after_check(index: usize) {
    follow(&format!("after-check-{index}"));
}

/// `written` is a file of the plan: the fault a test plants at "the answer is not sent yet" belongs to
/// the folder it lies in.
pub fn after_commit(written: Option<&Path>) {
    follow("after-commit");
    if let Some(written) = written {
        let _ = perform(Operation::Answer, written, || Ok(()));
    }
}

/// The note the next whole-vault read meets while another program saves it, once.
pub fn note_saved_while_read() -> Option<String> {
    let folder = std::env::var_os(FOLDER_VARIABLE)?;
    let order = Path::new(&folder).join("vault-read");
    let slug = std::fs::read_to_string(&order).ok()?;
    std::fs::remove_file(&order).ok()?;
    Some(slug.trim().to_string())
}

fn follow(name: &str) {
    let Some(folder) = std::env::var_os(FOLDER_VARIABLE) else {
        return;
    };
    let order = Path::new(&folder).join(name);
    let Ok(text) = std::fs::read_to_string(&order) else {
        return;
    };
    let planted = text
        .split_once('\n')
        .is_some_and(|(path, content)| std::fs::write(path, content).is_ok());
    if !planted || std::fs::remove_file(&order).is_err() {
        eprintln!(
            "[ontology-atlas-mcp] the planted edit {} was not made",
            order.display()
        );
    }
}
