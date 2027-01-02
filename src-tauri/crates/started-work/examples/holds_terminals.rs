//! Holds the terminals of a closed Atlas in the tests, as the server beside the app does.

fn main() {
    #[cfg(unix)]
    if let Some(code) = held_terminals::run(std::env::args_os().skip(1)) {
        std::process::exit(code);
    }
}
