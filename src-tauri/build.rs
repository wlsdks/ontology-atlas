use std::{
    env,
    fs::{self, File},
    io::ErrorKind,
    path::{Path, PathBuf},
    time::SystemTime,
};

/// What the MCP program carries when it was built to stay on this computer.
const UNSHIPPED_MARK: &str = "ontology-atlas-mcp:unshipped-build";

fn main() {
    println!("cargo::rerun-if-env-changed=ATLAS_UNSHIPPED_BUILD");
    let mut attributes = tauri_build::Attributes::new();
    if targets_windows_msvc() {
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
        embed_app_manifest_in_every_target();
    }
    if env::var("PROFILE").is_ok_and(|profile| profile == "debug") {
        place_mcp_stand_in();
    } else if env::var_os("ATLAS_UNSHIPPED_BUILD").is_none() {
        refuse_unshipped_mcp_program();
    }
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}

/// tauri-build refuses to compile the app while the file `externalBin` names is missing, and no test
/// or lint starts that file, so a debug build puts an empty one where there is none. It is dated
/// 1970: the launcher and the push hook then take it for a stale program and build a real one.
fn place_mcp_stand_in() {
    let program = mcp_program();
    if let Some(folder) = program.parent() {
        fs::create_dir_all(folder).expect("the folder of the MCP program");
    }
    match File::create_new(program) {
        Ok(stand_in) => stand_in
            .set_modified(SystemTime::UNIX_EPOCH)
            .expect("the date of the MCP program's stand-in"),
        Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
        Err(error) => panic!("cannot place a stand-in for the MCP program: {error}"),
    }
}

/// The app ships the MCP program lying beside it, whoever put it there. An empty stand-in, or the
/// quick build agents run from a checkout (`UNSHIPPED_MARK` in `crates/mcp-server/src/main.rs`),
/// stops the build here. A measuring run that sets
/// `ATLAS_UNSHIPPED_BUILD` ships nothing and is not asked.
fn refuse_unshipped_mcp_program() {
    let program = mcp_program();
    // tauri-build names the file when it is missing.
    let Ok(bytes) = fs::read(&program) else {
        return;
    };
    let mark = UNSHIPPED_MARK.as_bytes();
    assert!(
        !bytes.is_empty() && !bytes.windows(mark.len()).any(|part| part == mark),
        "{} is not a program to ship; run `pnpm mcp:build-binary` first",
        program.display()
    );
}

/// The file Tauri's `externalBin` names for the target being built.
fn mcp_program() -> PathBuf {
    let target = env::var("TARGET").expect("Cargo names the target");
    let suffix = if target.contains("windows") {
        ".exe"
    } else {
        ""
    };
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("binaries")
        .join(format!("ontology-atlas-mcp-{target}{suffix}"))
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
