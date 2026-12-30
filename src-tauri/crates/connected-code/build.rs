//! Gives this crate's test programs the app's Windows manifest (`src-tauri/app_manifest.rs`).

#[path = "../../app_manifest.rs"]
mod app_manifest;

fn main() {
    app_manifest::embed_in_every_target("../../windows-app-manifest.xml");
}
