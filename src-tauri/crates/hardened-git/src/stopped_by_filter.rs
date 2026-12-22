//! Reading what `git` says when what stands in for a filter stopped it.
//!
//! `git` repeats the whole value of a filter that failed, which here is shell code of
//! `crate::filter_values`, and then names the file. A file may change after a run was checked, and a
//! hook of a commit may compare any file, so a run can come to that point after it started. It is
//! then answered as one refused before it did, and no line with a stand-in in it is passed on.

use std::process::{Command, Output};

use crate::HardeningError;
use crate::filter_values::STAND_IN;

/// What a hardened `command` came to: [`HardeningError::FilterReplaced`] with the files when it
/// failed and a filter that only the repository names was asked for, and otherwise its `output`.
/// Whoever starts a command of [`crate::hardened_command`] and passes on what `git` said reads it
/// through here; [`crate::run_git`] does.
pub fn checked_output(command: &Command, mut output: Output) -> Result<Output, HardeningError> {
    let endings = endings(command);
    if endings.is_empty() {
        return Ok(output);
    }
    if !output.status.success() {
        let files = stopped_at(&endings, &String::from_utf8_lossy(&output.stderr));
        if !files.is_empty() {
            return Err(HardeningError::FilterReplaced(files));
        }
    }
    output.stderr = without_stand_ins(&output.stderr);
    Ok(output)
}

/// How `git` ends the line that names a file, for each filter the command has a stand-in for. One
/// the person's own config names has none, so what it says about its own failure stays.
fn endings(command: &Command) -> Vec<String> {
    let settings = command.get_args().filter_map(|arg| arg.to_str());
    let filters = settings.filter_map(|setting| setting.strip_prefix("filter."));
    filters
        .filter_map(|filter| {
            let stands_in = |key: &str| filter.split_once(&format!(".{key}={STAND_IN}"));
            if let Some((name, _)) = stands_in("clean").or_else(|| stands_in("process")) {
                return Some(format!(": clean filter '{name}' failed"));
            }
            // Nothing stands in at the other end, which stops `git` too.
            let name = filter.strip_suffix(".smudge=")?;
            Some(format!(": smudge filter {name} failed"))
        })
        .collect()
}

/// The files of those lines. A hook may have set them in or put words before them.
fn stopped_at(endings: &[String], words: &str) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    for line in words.lines().map(str::trim) {
        let named = endings.iter().find_map(|ending| line.strip_suffix(ending));
        let Some(named) = named else { continue };
        let file = named.split_once("fatal: ").map_or(named, |(_, file)| file);
        if !files.iter().any(|known| known == file) {
            files.push(file.to_string());
        }
    }
    files
}

/// A stand-in is one line, and this mark is at its start.
fn without_stand_ins(words: &[u8]) -> Vec<u8> {
    let mark = STAND_IN.as_bytes();
    words
        .split_inclusive(|byte| *byte == b'\n')
        .filter(|line| !line.windows(mark.len()).any(|part| part == mark))
        .flatten()
        .copied()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn command(settings: &[&str]) -> Command {
        let mut command = Command::new("git");
        for setting in settings {
            command.args(["-c", setting]);
        }
        command
    }

    #[test]
    fn a_file_is_read_from_the_line_of_a_filter_that_was_stood_in_for() {
        let clean = format!("filter.o'dd: name.clean={STAND_IN}exit 1");
        let process = format!("filter.long.process={STAND_IN}exit 1");
        let command = command(&[
            &clean,
            "filter.o'dd: name.smudge=",
            &process,
            "filter.own.clean=a-program",
            "filter.own.smudge=a-program",
        ]);
        let endings = endings(&command);
        let words = "\
            fatal: a: b.md: clean filter 'o'dd: name' failed\n\
            \x20   fatal: docs/c d.md: smudge filter o'dd: name failed\r\n\
            hook | fatal: e.md: clean filter 'long' failed\n\
            fatal: e.md: clean filter 'long' failed\n\
            fatal: f.md: clean filter 'own' failed\n\
            fatal: f.md: smudge filter own failed\n\
            clean filter 'long' failed\n";
        assert_eq!(
            stopped_at(&endings, words),
            ["a: b.md", "docs/c d.md", "e.md"]
        );
    }

    #[test]
    fn a_line_with_a_stand_in_is_left_out_and_every_other_stays() {
        let words = format!(
            "one\n    error: external filter '{STAND_IN}f=%f' failed 1\nerror: external filter \
             'a-program' failed 1\ntwo {STAND_IN}"
        );
        assert_eq!(
            String::from_utf8_lossy(&without_stand_ins(words.as_bytes())),
            "one\nerror: external filter 'a-program' failed 1\n"
        );
    }
}
