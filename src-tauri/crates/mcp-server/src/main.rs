//! The local ontology read and write server, started by an agent over stdio. It ships as the sidecar
//! `ontology-atlas-mcp`; the Cargo binary is named `ontology-atlas-mcp-rust` (see `Cargo.toml`).
//!
//! Environment: `OATLAS_VAULT` (vault root, default the working folder), `OATLAS_READ_ONLY`,
//! `OATLAS_TOOL_PROFILE`, `OATLAS_WRITE_CONSENT`.
//!
//! `--relay <socket>` makes it the way to the running app instead, with no vault and no tool of its own.

use std::path::Path;

fn main() {
    let mut arguments = std::env::args_os().skip(1);
    let code = match (arguments.next(), arguments.next()) {
        (Some(option), Some(socket)) if option == "--relay" => {
            mcp_server::relay::run(Path::new(&socket))
        }
        _ => mcp_server::server::run_stdio(),
    };
    std::process::exit(code);
}
