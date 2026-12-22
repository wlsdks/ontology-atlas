use std::{
    env,
    fs::{self, File},
    io::ErrorKind,
    path::Path,
    time::{Duration, SystemTime},
};

fn main() {
    let mut attributes = tauri_build::Attributes::new();
    if targets_windows_msvc() {
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
        embed_app_manifest_in_every_target();
    }
    place_mcp_stand_in();
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}

/// tauri-build refuses to compile the app while the file `externalBin` names is missing, and neither
/// compiling, a test nor a lint starts it, so an empty one goes where there is none. Packaging looks
/// at the file again and refuses an empty one (`scripts/packaging/check-shipped-program.mjs`).
fn place_mcp_stand_in() {
    let target = env::var("TARGET").expect("Cargo names the target");
    let suffix = if target.contains("windows") {
        ".exe"
    } else {
        ""
    };
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
    fs::create_dir_all(&folder).expect("the folder of the MCP program");
    match File::create_new(folder.join(format!("ontology-atlas-mcp-{target}{suffix}"))) {
        // Dated before this script started, so the next build does not compile the app again.
        Ok(stand_in) => stand_in
            .set_modified(SystemTime::now() - Duration::from_secs(5))
            .expect("the date of the MCP program's stand-in"),
        Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
        Err(error) => panic!("cannot place a stand-in for the MCP program: {error}"),
    }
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
