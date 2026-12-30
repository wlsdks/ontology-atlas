use std::{
    env,
    fs::{self, File},
    io::ErrorKind,
    path::PathBuf,
    time::{Duration, SystemTime},
};

mod app_manifest;

fn main() {
    let mut attributes = tauri_build::Attributes::new();
    if app_manifest::targets_windows_msvc() {
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
        app_manifest::embed_in_every_target("windows-app-manifest.xml");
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
    let crate_folder = env::var_os("CARGO_MANIFEST_DIR").expect("Cargo names the crate's folder");
    let folder = PathBuf::from(crate_folder).join("binaries");
    fs::create_dir_all(&folder).expect("the folder of the MCP program");
    let stand_in = folder.join(format!("ontology-atlas-mcp-{target}{suffix}"));
    let placed = match File::create_new(stand_in) {
        // Dated before this script started, so the next build does not compile the app again.
        Ok(file) => file.set_modified(SystemTime::now() - Duration::from_secs(5)),
        Err(error) if error.kind() == ErrorKind::AlreadyExists => Ok(()),
        Err(error) => Err(error),
    };
    placed.expect("a stand-in for the MCP program");
}
