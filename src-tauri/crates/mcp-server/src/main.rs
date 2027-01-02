//! The local ontology read and write server, started by an agent over stdio. It ships as the sidecar
//! `ontology-atlas-mcp`; the Cargo binary is named `ontology-atlas-mcp-rust` (see `Cargo.toml`).
//!
//! Environment: `OATLAS_VAULT` (vault root, default the working folder), `OATLAS_READ_ONLY`,
//! `OATLAS_TOOL_PROFILE`, `OATLAS_WRITE_CONSENT`.
//!
//! `--agent-hook` makes it the program an agent starts to report to the app: `hook_relay` alone runs, and
//! nothing of the server.
//! `--hold-terminals <folder>` makes it the holder of the terminals that go on while the app is closed.
//! `--relay <socket>` makes it the way to the running app instead, with no vault and no tool of its own.

use std::path::Path;

fn main() {
    if let Some(code) = hook_relay::run(std::env::args_os().skip(1)) {
        std::process::exit(code);
    }
    #[cfg(unix)]
    if let Some(code) = held_terminals::run(std::env::args_os().skip(1)) {
        std::process::exit(code);
    }
    let mut arguments = std::env::args_os().skip(1);
    let code = match (arguments.next(), arguments.next()) {
        (Some(option), Some(socket)) if option == "--relay" => {
            mcp_server::relay::run(Path::new(&socket))
        }
        _ => mcp_server::server::run_stdio(),
    };
    std::process::exit(code);
}
