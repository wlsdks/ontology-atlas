//! The file name of the script a Node.js or Python program runs, out of the block in which macOS
//! hands over a program's arguments and environment. One name leaves this file; the block is erased
//! before it does, and nothing here prints an argument.

#[cfg(test)]
mod tests;

use zeroize::Zeroize;

use super::attribute::ToolGroup;
use super::folders::FILE_NAME_MAX;
use crate::work_status::agent_sessions::plain_text::PlainText;
use crate::work_status::command_line::would_mask;

/// `kern.argmax`: what macOS lets arguments and environment take together.
const BLOCK_BYTES: usize = 1024 * 1024;
/// The arguments start at a multiple of this, counted from the program's path.
const ALIGNMENT: usize = 8;
/// The longest path macOS opens, in bytes.
const WORD_MAX_BYTES: usize = 1024;

/// Node.js options that take the next word unless a `=` holds their value.
const NODE_WITH_VALUE: [&str; 21] = [
    "-C",
    "-r",
    "--conditions",
    "--diagnostic-dir",
    "--disable-warning",
    "--dns-result-order",
    "--env-file",
    "--env-file-if-exists",
    "--experimental-loader",
    "--icu-data-dir",
    "--import",
    "--input-type",
    "--inspect-port",
    "--localstorage-file",
    "--max-http-header-size",
    "--openssl-config",
    "--redirect-warnings",
    "--require",
    "--title",
    "--unhandled-rejections",
    "--watch-path",
];
/// Node.js options that never take the next word; each may also be written `--no-…`.
const NODE_ALONE: [&str; 26] = [
    "--deprecation",
    "--enable-source-maps",
    "--experimental-require-module",
    "--experimental-sqlite",
    "--experimental-transform-types",
    "--experimental-vm-modules",
    "--experimental-webstorage",
    "--expose-gc",
    "--insecure-http-parser",
    "--inspect",
    "--inspect-brk",
    "--inspect-wait",
    "--network-family-autoselection",
    "--openssl-legacy-provider",
    "--pending-deprecation",
    "--preserve-symlinks",
    "--preserve-symlinks-main",
    "--strip-types",
    "--throw-deprecation",
    "--trace-deprecation",
    "--trace-uncaught",
    "--trace-warnings",
    "--use-system-ca",
    "--warnings",
    "--watch",
    "--watch-preserve-output",
];
/// Options of Node.js's engine, whose value only a `=` gives.
const NODE_WITH_ATTACHED_VALUE: [&str; 5] = [
    "--max-heap-size",
    "--max-old-space-size",
    "--max-semi-space-size",
    "--stack-size",
    "--stack-trace-limit",
];
/// Words after `node` that are a command of its own, not a script.
const NODE_COMMANDS: [&str; 2] = ["debug", "inspect"];
const PYTHON_LONG_WITH_VALUE: &str = "--check-hash-based-pycs";
/// Python's one-letter options, which may be written together (`-Bu`).
const PYTHON_ALONE: &str = "bBdEiIOPqRsSuvx";
const PYTHON_WITH_VALUE: &str = "WX";

/// Zeros its bytes when it goes, in writes the compiler may not leave out.
struct Erased<'a>(&'a mut [u8]);

impl Drop for Erased<'_> {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

/// The script that the `kind` program whose block `read` writes was started with. `read` answers
/// how many bytes it wrote.
pub(super) fn script_name(
    kind: ToolGroup,
    read: impl FnOnce(&mut [u8]) -> Option<usize>,
) -> Option<PlainText> {
    name_in(&mut vec![0; BLOCK_BYTES], kind, read)
}

/// O(length of the block).
fn name_in(
    block: &mut [u8],
    kind: ToolGroup,
    read: impl FnOnce(&mut [u8]) -> Option<usize>,
) -> Option<PlainText> {
    let block = Erased(block);
    let written = read(block.0)?;
    let (program, mut arguments) = program_and_arguments(block.0.get(..written)?)?;
    if !is_runtime(kind, file_name(as_text(program)?)) {
        return None;
    }
    let own_name = as_text(arguments.next()?)?;
    if is_runtime(kind, file_name(own_name)) {
        shown(script_word(kind, arguments)?)
    } else {
        shown(renamed_to(kind, own_name)?)
    }
}

/// The program's path, then its arguments from its own name on: as many as the block counts, so
/// never a word of the environment, which follows them.
fn program_and_arguments(block: &[u8]) -> Option<(&[u8], impl Iterator<Item = &[u8]>)> {
    let (count, strings) = block.split_first_chunk()?;
    let count = usize::try_from(i32::from_ne_bytes(*count)).ok()?;
    let path_length = strings.iter().position(|byte| *byte == 0)?;
    // Counted, not searched: a program may be given an empty name, which looks like more filling.
    let first = (path_length + 1).next_multiple_of(ALIGNMENT);
    let arguments = strings
        .get(first..)?
        .split_inclusive(|byte| *byte == 0)
        .map_while(|word| word.strip_suffix(&[0]))
        .take(count);
    Some((strings.get(..path_length)?, arguments))
}

fn as_text(word: &[u8]) -> Option<&str> {
    std::str::from_utf8(word).ok()
}

fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn is_runtime(kind: ToolGroup, name: &str) -> bool {
    match kind {
        ToolGroup::Node => matches!(name, "node" | "nodejs"),
        ToolGroup::Python => name
            .strip_prefix("python")
            .or_else(|| name.strip_prefix("Python"))
            .is_some_and(|version| version.bytes().all(|b| b.is_ascii_digit() || b == b'.')),
        _ => false,
    }
}

/// The first word of the name a program gave itself, such as `next-server (v15)`. It writes that
/// name over its arguments, so none of them is looked at.
fn renamed_to(kind: ToolGroup, own_name: &str) -> Option<&str> {
    let word = own_name.split(' ').next()?;
    let is_plain = word.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && word
            .bytes()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'.' | b'_' | b'-'));
    (is_plain && !is_runtime(kind, word)).then_some(word)
}

/// The first of `words` that is no option and no option's value. `None` once an option is not
/// listed: what follows it could be its value.
fn script_word<'a>(kind: ToolGroup, mut words: impl Iterator<Item = &'a [u8]>) -> Option<&'a str> {
    loop {
        let word = as_text(words.next()?)?;
        if word == "--" {
            return as_text(words.next()?);
        }
        if !word.starts_with('-') {
            let is_command = kind == ToolGroup::Node && NODE_COMMANDS.contains(&word);
            return (!is_command).then_some(word);
        }
        let takes_next = match kind {
            ToolGroup::Node => node_option_takes_next(word)?,
            ToolGroup::Python => python_option_takes_next(word)?,
            _ => return None,
        };
        if takes_next {
            words.next()?;
        }
    }
}

/// `None` for an option that is not listed.
fn node_option_takes_next(word: &str) -> Option<bool> {
    let (option, has_value) = word
        .split_once('=')
        .map_or((word, false), |(option, _)| (option, true));
    let is_in = |options: &[&str]| options.iter().any(|listed| is_same_option(listed, option));
    let is_negated = NODE_ALONE.iter().any(|listed| {
        let rest = option
            .strip_prefix("--no-")
            .or_else(|| option.strip_prefix("--no_"));
        rest.zip(listed.strip_prefix("--"))
            .is_some_and(|(rest, listed)| is_same_option(listed, rest))
    });
    if is_in(&NODE_WITH_VALUE) {
        Some(!has_value)
    } else if is_in(&NODE_ALONE) || is_negated || (has_value && is_in(&NODE_WITH_ATTACHED_VALUE)) {
        Some(false)
    } else {
        None
    }
}

/// Node.js reads `_` in an option as `-`.
fn is_same_option(listed: &str, written: &str) -> bool {
    listed.len() == written.len()
        && listed
            .bytes()
            .zip(written.bytes())
            .all(|(listed, written)| listed == if written == b'_' { b'-' } else { written })
}

/// `None` for an option that is not listed, `-c`, `-m` and standard input (`-`) among them.
fn python_option_takes_next(word: &str) -> Option<bool> {
    if word == PYTHON_LONG_WITH_VALUE {
        return Some(true);
    }
    let letters = word
        .strip_prefix('-')
        .filter(|letters| !letters.is_empty())?;
    for (at, letter) in letters.char_indices() {
        if PYTHON_WITH_VALUE.contains(letter) {
            // What is left of the word is the value.
            return Some(at + 1 == letters.len());
        }
        if !PYTHON_ALONE.contains(letter) {
            return None;
        }
    }
    Some(false)
}

/// The file name of `word`, cleaned; none for a word that may hold a secret.
fn shown(word: &str) -> Option<PlainText> {
    if word.len() > WORD_MAX_BYTES || word.contains('=') || would_mask(word) {
        return None;
    }
    let name = Some(file_name(word)).filter(|name| !matches!(*name, "." | ".."))?;
    PlainText::line(name, FILE_NAME_MAX).filter(|name| !would_mask(name.text()))
}
