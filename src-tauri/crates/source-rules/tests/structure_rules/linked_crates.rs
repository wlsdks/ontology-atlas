//! T25: a crate the app links is named by its code. Cargo and clippy build one nothing uses, so a
//! feature that is taken out would leave its crate, and that crate's own, in every build.

use std::collections::{BTreeMap, BTreeSet};

use crate::tree_names::File;

/// O(names spelled in the app's files).
pub fn offences(linked: &BTreeSet<String>, files: &[File]) -> Vec<String> {
    let mut unnamed: BTreeMap<String, &String> = linked
        .iter()
        .map(|name| (name.replace('-', "_"), name))
        .collect();
    let of_the_app = files.iter().filter(|file| file.place.starts_with("src/"));
    for name in of_the_app.flat_map(|file| file.paths.iter().flatten()) {
        unnamed.remove(name);
    }
    unnamed
        .into_values()
        .map(|name| {
            format!(
                "[T25] nothing in `src/` names the crate `{name}`: take it out of \
                 `src-tauri/Cargo.toml`, then run `pnpm notice:build`"
            )
        })
        .collect()
}
