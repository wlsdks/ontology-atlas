//! Gives this crate's test programs the app's Windows manifest (`src-tauri/app_manifest.rs`).

use std::path::Path;

#[path = "../../app_manifest.rs"]
mod app_manifest;

fn main() {
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(2);
    app_manifest::embed_in_every_target(app.expect("the crate lies in `src-tauri/crates`"));
}
