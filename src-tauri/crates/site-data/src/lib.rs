//! The `site-data` program: what the site build and the tests need from Rust outside the app.
//! The installed app never runs it.
//!
//! ```text
//! site-data layout            one layout request on stdin, its reply on stdout
//! site-data layout --seeded   the same request answered with the seeded placement
//! site-data measure --font <file>
//!                             a JSON list of texts on stdin, their widths in px on stdout
//! site-data graph --vault <folder> --locale <xx> [--translation <folder>]
//!                             the website sample's graph as JSON on stdout
//! site-data serve             one JSON question per line on stdin, about a source's text or the open
//!                             folder's names, one JSON answer per line on stdout, until stdin closes
//! ```
//!
//! `serve` answers every line, a refused or malformed one with its error, and exits 0 at the end.
//! Exit status: 0 answered; 1 the input was refused (the reason on stderr, naming no id or text but
//! for `graph`, which reads Atlas's own sample); 2 the command line is wrong.

mod graph;
mod kerning;
mod layout;
pub mod measure;
mod name_search;
mod serve;

use std::io::{BufReader, Read, Write};
use std::path::Path;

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

const USAGE: &str = "usage: site-data layout [--seeded]\n       site-data measure --font <file>\n       site-data graph --vault <folder> --locale <xx> [--translation <folder>]\n       site-data serve\n";

fn answer_graph(vault: &str, locale: &str, translation: Option<&str>) -> Result<Vec<u8>, String> {
    let sample = graph::Sample {
        vault: Path::new(vault),
        translation: translation.map(Path::new),
        locale,
    };
    graph::answer(&sample).map_err(|refusal| refusal.to_string())
}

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
        ["measure", "--font", font] => measure::answer_file(input, Path::new(font)),
        ["graph", "--vault", vault, "--locale", locale] => answer_graph(vault, locale, None),
        ["graph", "--vault", vault, "--locale", locale, "--translation", folder] => {
            answer_graph(vault, locale, Some(folder))
        }
        ["serve"] => {
            return match serve::answer_lines(&mut BufReader::new(input), output) {
                Ok(()) => Exit::Answered,
                Err(error) => {
                    let _ = writeln!(errors, "site-data: serve ended early: {error}");
                    Exit::Refused
                }
            }
        }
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
