//! The `site-data` program; the commands are described in `lib.rs`, and one more here, which the
//! script that checks the repository's own vault runs:
//!
//! ```text
//! site-data validate --vault <folder>
//!                             every finding of the folder, as `validate_vault` reports it with no
//!                             repository named, as JSON on stdout
//! ```

mod validate;

use std::io::Write;
use std::path::Path;

use site_data::Exit;

const USAGE: &str = "usage: site-data validate --vault <folder>\n";

/// What a command line asks of this file.
enum Asked {
    /// A command `lib.rs` answers.
    Elsewhere,
    /// `validate`, spelled wrong.
    Usage,
    Answer(Result<Vec<u8>, String>),
}

fn asked(words: &[&str]) -> Asked {
    match words {
        ["validate", "--vault", vault] => {
            Asked::Answer(validate::answer(Path::new(vault)).map_err(|refusal| refusal.to_string()))
        }
        ["validate", ..] => Asked::Usage,
        _ => Asked::Elsewhere,
    }
}

fn run(args: &[String]) -> Exit {
    let words: Vec<&str> = args.iter().map(String::as_str).collect();
    // Not its lock, which would stay on this thread: `serve` writes from another.
    let mut output = std::io::stdout();
    let mut errors = std::io::stderr().lock();
    let answered = match asked(&words) {
        Asked::Elsewhere => {
            return site_data::run(args, &mut std::io::stdin().lock(), &mut output, &mut errors);
        }
        Asked::Usage => {
            let _ = errors.write_all(USAGE.as_bytes());
            return Exit::Usage;
        }
        Asked::Answer(answered) => answered,
    };
    match answered {
        Ok(bytes) => match output.write_all(&bytes).and_then(|()| output.flush()) {
            Ok(()) => Exit::Answered,
            Err(error) => {
                let _ = writeln!(errors, "site-data: could not write the answer: {error}");
                Exit::Refused
            }
        },
        Err(reason) => {
            let _ = writeln!(errors, "site-data: {reason}");
            Exit::Refused
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    std::process::exit(run(&args).code());
}
