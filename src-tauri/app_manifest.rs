//! The build step the app shares with each crate cut from it that holds an `AppHandle`.
//!
//! Tauri's menu code asks Common Controls for `TaskDialogIndirect`, which only version 6 has, and a
//! program gets that version by its manifest. tauri-build 2.6 links the manifest into the app binary
//! only, so a test program without this step stops with STATUS_ENTRYPOINT_NOT_FOUND before its first
//! test. A link argument reaches the package whose build script names it and no other, so each such
//! crate has a `build.rs` that calls this; `family_boundary.rs` refuses one that lacks it. tauri-build
//! 2.8 links it everywhere (tauri-apps/tauri#16320).

use std::{env, path::PathBuf};

pub fn targets_windows_msvc() -> bool {
    env::var("CARGO_CFG_TARGET_OS").is_ok_and(|os| os == "windows")
        && env::var("CARGO_CFG_TARGET_ENV").is_ok_and(|target_env| target_env == "msvc")
}

/// `from_crate` is `src-tauri/windows-app-manifest.xml`, as the crate reaches it. The linker is given it
/// without the `..` between. A wrong path stops the build on every system, not the linker on Windows alone.
pub fn embed_in_every_target(from_crate: &str) {
    // Asked as the script runs: a compiler cache hands one checkout the script another one built.
    let crate_folder = env::var_os("CARGO_MANIFEST_DIR").expect("Cargo names the crate's folder");
    let manifest = PathBuf::from(crate_folder).join(from_crate);
    assert!(manifest.is_file(), "no manifest at {}", manifest.display());
    if !targets_windows_msvc() {
        return;
    }
    let manifest = std::path::absolute(&manifest).expect("the place of the app's manifest");
    println!("cargo::rerun-if-changed={}", manifest.display());
    println!("cargo::rustc-link-arg=/MANIFEST:EMBED");
    println!(
        "cargo::rustc-link-arg=/MANIFESTINPUT:{}",
        manifest.display()
    );
    // tauri-build's default manifest has no UAC section; the linker would add one.
    println!("cargo::rustc-link-arg=/MANIFESTUAC:NO");
}
