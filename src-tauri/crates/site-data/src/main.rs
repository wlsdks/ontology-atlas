//! The `site-data` program; the commands are described in `lib.rs`, and two more here, which the
//! scripts that read the repository's own vault run:
//!
//! ```text
//! site-data validate --vault <folder>
//!                             every finding of the folder, as `validate_vault` reports it with no
//!                             repository named, as JSON on stdout
//! site-data findings          a JSON list of notes on stdin, what the site's vault generator
//!                             records of each on stdout (`findings.rs`)
//! ```

mod findings;
mod validate;

use std::io::Write;
use std::path::Path;

use site_data::Exit;

const USAGE: &str = "usage: site-data validate --vault <folder>\n       site-data findings\n";

/// What a command line asks of this file.
enum Asked {
    /// A command `lib.rs` answers.
    Elsewhere,
    /// `validate` or `findings`, spelled wrong.
    Usage,
    Answer(Result<Vec<u8>, String>),
}

fn asked(words: &[&str], input: &mut dyn std::io::Read) -> Asked {
    match words {
        ["validate", "--vault", vault] => {
            Asked::Answer(validate::answer(Path::new(vault)).map_err(|refusal| refusal.to_string()))
        }
        ["findings"] => {
            Asked::Answer(findings::answer(input).map_err(|refusal| refusal.to_string()))
        }
        ["validate" | "findings", ..] => Asked::Usage,
        _ => Asked::Elsewhere,
    }
}

fn run(args: &[String]) -> Exit {
    let words: Vec<&str> = args.iter().map(String::as_str).collect();
    let mut input = std::io::stdin().lock();
    let mut output = std::io::stdout().lock();
    let mut errors = std::io::stderr().lock();
    let answered = match asked(&words, &mut input) {
        Asked::Elsewhere => return site_data::run(args, &mut input, &mut output, &mut errors),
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
