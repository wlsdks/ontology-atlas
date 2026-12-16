//! An edit another program makes while a call is writing, planted by a test. The test build reads
//! the folder `ATLAS_TEST_PLANTED_EDITS` names: before a plan applies its entry `n`, the file
//! `before-entry-<n>` there says where to write (its first line) and what (the rest), once. The
//! shipped program has no such feature, so no environment variable reaches its writes.

#![expect(
    clippy::disallowed_methods,
    reason = "a test build writes the file another program would"
)]

use std::path::Path;

const FOLDER_VARIABLE: &str = "ATLAS_TEST_PLANTED_EDITS";

pub fn before_entry(index: usize) {
    let Some(folder) = std::env::var_os(FOLDER_VARIABLE) else {
        return;
    };
    let order = Path::new(&folder).join(format!("before-entry-{index}"));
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
