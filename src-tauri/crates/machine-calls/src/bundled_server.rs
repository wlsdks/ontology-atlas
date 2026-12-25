//! The MCP server that lies beside the app's own program: where it is, and whether this build has one.

use std::path::{Path, PathBuf};

/// Must match `MCP_BINARY_NAME` in `scripts/lib/packaging/mcp-binary.mjs`; Tauri's `externalBin`
/// bakes it into Contents/MacOS.
const MCP_BINARY_NAME: &str = "ontology-atlas-mcp";

pub fn bundled_binary_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "ontology-atlas-mcp.exe"
    } else {
        MCP_BINARY_NAME
    }
}

/// A sibling of the app executable; `tauri dev` copies it next to the dev executable.
pub fn resolve_bundled_binary() -> Result<PathBuf, String> {
    let exe = std::env::current_exe()
        .map_err(|e| format!("could not resolve the app executable: {e}"))?;
    let dir = exe
        .parent()
        .ok_or_else(|| String::from("the app executable has no parent directory"))?;
    Ok(dir.join(bundled_binary_name()))
}

/// Whether a program lies at `path`. A development build of the app carries an empty stand-in for a
/// server nobody built (`build.rs`), which is no program.
pub fn is_built(path: &Path) -> bool {
    std::fs::metadata(path).is_ok_and(|file| file.is_file() && file.len() > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_stand_in_is_no_built_program() {
        let folder = tempfile::tempdir().expect("a folder");
        let program = folder.path().join(MCP_BINARY_NAME);
        assert!(!is_built(&program));
        std::fs::write(&program, "").expect("a stand-in");
        assert!(!is_built(&program));
        std::fs::write(&program, "program").expect("a program");
        assert!(is_built(&program));
        assert!(!is_built(folder.path()));
    }
}
