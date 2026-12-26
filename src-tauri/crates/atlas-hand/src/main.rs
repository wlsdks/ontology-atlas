//! The helper "Atlas Hand". Atlas alone starts it and asks it; it decides nothing but what it refuses.
#![deny(unsafe_code)]

#[cfg(target_os = "macos")]
mod asked;

use std::process::ExitCode;

#[cfg(target_os = "macos")]
fn main() -> ExitCode {
    match asked::answer_all(std::io::stdin().lock(), std::io::stdout().lock()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => ExitCode::FAILURE,
    }
}

#[cfg(not(target_os = "macos"))]
fn main() -> ExitCode {
    eprintln!("atlas-hand is for macOS");
    ExitCode::FAILURE
}
