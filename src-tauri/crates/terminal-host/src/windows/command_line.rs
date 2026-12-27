//! One text for all arguments of a program, as Windows has it. Each program takes it apart itself, by the rules
//! of Microsoft's own C library, which those of Rust, Node and Go follow.

use std::ffi::{OsStr, OsString};
use std::os::windows::ffi::OsStrExt as _;
use std::path::{Path, PathBuf};

const QUOTE: u16 = b'"' as u16;
const BACKSLASH: u16 = b'\\' as u16;
/// Windows starts no program with more, the last zero among them.
const LONGEST: usize = 32_767;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CommandLine {
    pub(crate) program: PathBuf,
    line: Vec<u16>,
}

impl CommandLine {
    /// `None` where it would be longer than Windows takes, or hold a zero.
    pub(crate) fn of(program: &Path, arguments: &[OsString]) -> Option<Self> {
        let mut line = Vec::new();
        add(&mut line, program.as_os_str());
        for argument in arguments {
            line.push(u16::from(b' '));
            add(&mut line, argument);
        }
        let is_carried = line.len() < LONGEST && !line.contains(&0);
        is_carried.then(|| Self {
            program: program.to_path_buf(),
            line,
        })
    }

    pub(crate) fn ended_by_a_zero(&self) -> Vec<u16> {
        self.line.iter().copied().chain([0]).collect()
    }
}

/// Backslashes count only before a quote: there each stands twice, and one more before a quote of the text's own.
fn add(line: &mut Vec<u16>, argument: &OsStr) {
    line.push(QUOTE);
    let mut backslashes = 0;
    for letter in argument.encode_wide() {
        match letter {
            BACKSLASH => backslashes += 1,
            QUOTE => {
                line.extend(std::iter::repeat_n(BACKSLASH, backslashes + 1));
                backslashes = 0;
            }
            _ => backslashes = 0,
        }
        line.push(letter);
    }
    line.extend(std::iter::repeat_n(BACKSLASH, backslashes));
    line.push(QUOTE);
}

impl std::fmt::Display for CommandLine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        self.program.display().fmt(f)
    }
}

#[cfg(test)]
mod tests {
    use std::os::windows::ffi::OsStringExt as _;

    use super::*;

    fn line(arguments: &[&str]) -> String {
        let arguments: Vec<OsString> = arguments.iter().map(Into::into).collect();
        let line = CommandLine::of(Path::new("a b.exe"), &arguments).unwrap();
        OsString::from_wide(&line.line).into_string().unwrap()
    }

    #[test]
    fn quotes_and_the_backslashes_before_them_are_marked() {
        assert_eq!(line(&["", "a b"]), r#""a b.exe" "" "a b""#);
        assert_eq!(line(&[r#"say "hi""#]), r#""a b.exe" "say \"hi\"""#);
        assert_eq!(line(&[r"C:\a b\"]), r#""a b.exe" "C:\a b\\""#);
        assert_eq!(line(&[r#"\\"a\b"#]), r#""a b.exe" "\\\\\"a\b""#);
        assert_eq!(line(&["%PATH% & ^\n한"]), "\"a b.exe\" \"%PATH% & ^\n한\"");
    }

    #[test]
    fn one_that_windows_would_not_take_is_none() {
        let of = |argument: String| CommandLine::of(Path::new("a"), &[argument.into()]);
        assert!(of("x".repeat(LONGEST - 7)).is_some());
        assert!(of("x".repeat(LONGEST - 6)).is_none());
        assert!(of("a\0b".into()).is_none());
    }
}
