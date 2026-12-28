//! Gives this crate's test programs the app's Windows manifest (`src-tauri/app_manifest.rs`).

use std::path::Path;

#[path = "../../app_manifest.rs"]
mod app_manifest;

fn main() {
    let crate_folder = Path::new(env!("CARGO_MANIFEST_DIR"));
    app_manifest::embed_in_every_target(&crate_folder.join("../../windows-app-manifest.xml"));
}
