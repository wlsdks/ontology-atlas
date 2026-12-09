use std::{env, path::Path};

fn main() {
    let mut attributes = tauri_build::Attributes::new();
    if targets_windows_msvc() {
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
        embed_app_manifest_in_every_target();
    }
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}

fn targets_windows_msvc() -> bool {
    env::var("CARGO_CFG_TARGET_OS").is_ok_and(|os| os == "windows")
        && env::var("CARGO_CFG_TARGET_ENV").is_ok_and(|target_env| target_env == "msvc")
}

/// tauri-build 2.6 links the manifest into the app binary only, so the lib's test binary loads
/// Common Controls 5, which has no `TaskDialogIndirect` for Tauri's menu code, and stops with
/// STATUS_ENTRYPOINT_NOT_FOUND. tauri-build 2.8 links it everywhere (tauri-apps/tauri#16320).
fn embed_app_manifest_in_every_target() {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR")).join("windows-app-manifest.xml");
    println!("cargo::rerun-if-changed={}", manifest.display());
    println!("cargo::rustc-link-arg=/MANIFEST:EMBED");
    println!(
        "cargo::rustc-link-arg=/MANIFESTINPUT:{}",
        manifest.display()
    );
    // tauri-build's default manifest has no UAC section; the linker would add one.
    println!("cargo::rustc-link-arg=/MANIFESTUAC:NO");
}
