//! The local ontology read and write server, started by an agent over stdio. It ships as the sidecar
//! `ontology-atlas-mcp`; the Cargo binary is named `ontology-atlas-mcp-rust` (see `Cargo.toml`).
//!
//! Environment: `OATLAS_VAULT` (vault root, default the working folder), `OATLAS_READ_ONLY`,
//! `OATLAS_TOOL_PROFILE`, `OATLAS_WRITE_CONSENT`.

fn main() {
    std::process::exit(mcp_server::server::run_stdio());
}

/// Carried by a program built to stay on this computer (`scripts/lib/unshipped-release.mjs` sets the
/// variable). The app's build script and the MCP bundle look for it and refuse to ship that program.
#[used]
static UNSHIPPED_MARK: &str = match option_env!("ATLAS_UNSHIPPED_BUILD") {
    Some(_) => "ontology-atlas-mcp:unshipped-build",
    None => "",
};
