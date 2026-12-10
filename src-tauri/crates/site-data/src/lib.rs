//! The `site-data` program: what the site build and the tests need from Rust outside the app.
//! The installed app never runs it.
//!
//! ```text
//! site-data layout            one layout request on stdin, its reply on stdout
//! site-data layout --seeded   the same request answered with the seeded placement
//! site-data measure --font <file>
//!                             a JSON list of texts on stdin, their widths in px on stdout
//! ```
//!
//! Exit status: 0 answered; 1 the input was refused (the reason on stderr, naming no id or text);
//! 2 the command line is wrong.

mod kerning;
mod layout;
pub mod measure;

use std::io::{Read, Write};

/// How a run ended, as the process's exit status.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Exit {
    Answered,
    Refused,
    Usage,
}

impl Exit {
    pub fn code(self) -> i32 {
        match self {
            Exit::Answered => 0,
            Exit::Refused => 1,
            Exit::Usage => 2,
        }
    }
}

const USAGE: &str = "usage: site-data layout [--seeded]\n       site-data measure --font <file>\n";

/// Runs one command: `args` are the arguments after the program's name.
pub fn run(
    args: &[String],
    input: &mut dyn Read,
    output: &mut dyn Write,
    errors: &mut dyn Write,
) -> Exit {
    let words: Vec<&str> = args.iter().map(String::as_str).collect();
    let answered = match words.as_slice() {
        ["layout"] => layout::answer(input, layout::Placement::Settled),
        ["layout", "--seeded"] => layout::answer(input, layout::Placement::Seeded),
        ["measure", "--font", font] => measure::answer_file(input, std::path::Path::new(font)),
        _ => {
            let _ = errors.write_all(USAGE.as_bytes());
            return Exit::Usage;
        }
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
