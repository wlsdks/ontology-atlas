//! Which program an agent's word names: the program itself, or what npm wrote to start it.
//!
//! npm writes a file for cmd, and cmd would read the person's message. So that file is read here instead, and
//! what it names is started without it. It is taken only where it says letter for letter what npm writes.

use std::ffi::OsString;
use std::fs;
use std::path::{Component, Path, PathBuf};

const LONGEST_SHIM: u64 = 16 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum AgentFile {
    Is {
        program: PathBuf,
        /// Go before all others.
        arguments: Vec<OsString>,
    },
    NotThere,
    /// Something of that name is there which Atlas starts nothing from.
    OfNoKnownForm(PathBuf),
}

/// The first of `folders` that has one decides, as it does in a shell.
pub(crate) fn find(command: &str, folders: &[PathBuf]) -> AgentFile {
    for folder in folders {
        let program = folder.join(format!("{command}.exe"));
        if program.is_file() {
            return AgentFile::Is {
                program,
                arguments: Vec::new(),
            };
        }
        let shim = folder.join(format!("{command}.cmd"));
        if shim.is_file() {
            return started_by(&shim, folder, folders).unwrap_or(AgentFile::OfNoKnownForm(shim));
        }
    }
    AgentFile::NotThere
}

fn started_by(shim: &Path, folder: &Path, folders: &[PathBuf]) -> Option<AgentFile> {
    if fs::metadata(shim).ok()?.len() > LONGEST_SHIM {
        return None;
    }
    let text = fs::read_to_string(shim).ok()?.replace("\r\n", "\n");
    let target = target_of(&text)?;
    let file = folder.join(target);
    if !file.is_file() {
        return None;
    }
    if text == of_a_program(target) {
        let is_program = file.extension()?.eq_ignore_ascii_case("exe");
        return is_program.then_some(AgentFile::Is {
            program: file,
            arguments: Vec::new(),
        });
    }
    if text != of_a_script(target) {
        return None;
    }
    let beside = [folder.to_path_buf()];
    let mut places = beside.iter().chain(folders);
    let node = places.find_map(|place| {
        let node = place.join("node.exe");
        node.is_file().then_some(node)
    })?;
    Some(AgentFile::Is {
        program: node,
        arguments: vec![file.into()],
    })
}

/// The file it names, below its own folder.
fn target_of(text: &str) -> Option<&str> {
    let call = text.trim_end().lines().last()?;
    let (_, target) = call.rsplit_once(r#""%dp0%\"#)?;
    let (target, _) = target.split_once('"')?;
    let mut parts = Path::new(target).components();
    let is_below = parts.all(|part| matches!(part, Component::Normal(_)));
    (is_below && !target.contains('%')).then_some(target)
}

const HEAD: &str = "@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0
";

fn of_a_program(target: &str) -> String {
    format!("{HEAD}\"%dp0%\\{target}\"   %*\n")
}

fn of_a_script(target: &str) -> String {
    format!(
        "{HEAD}
IF EXIST \"%dp0%\\node.exe\" (
  SET \"_prog=%dp0%\\node.exe\"
) ELSE (
  SET \"_prog=node\"
  SET PATHEXT=%PATHEXT:;.JS;=;%
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\{target}\" %*
"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const PROGRAM: &str = r"node_modules\@anthropic-ai\claude-code\bin\claude.exe";
    const SCRIPT: &str = r"node_modules\@openai\codex\bin\codex.js";

    struct Npm(tempfile::TempDir);

    impl Npm {
        fn with(shim: &str) -> Self {
            let npm = Self(tempfile::tempdir().unwrap());
            for file in [PROGRAM, SCRIPT] {
                let file = npm.0.path().join(file);
                fs::create_dir_all(file.parent().unwrap()).unwrap();
                fs::write(file, "a program").unwrap();
            }
            fs::write(npm.0.path().join("agent.cmd"), shim.replace('\n', "\r\n")).unwrap();
            npm
        }

        fn found(&self) -> AgentFile {
            find("agent", &[self.0.path().to_path_buf()])
        }
    }

    #[test]
    fn what_npm_writes_names_the_program_or_the_script() {
        let npm = Npm::with(&of_a_program(PROGRAM));
        let program = npm.0.path().join(PROGRAM);
        let is = |program, arguments| AgentFile::Is { program, arguments };
        assert_eq!(npm.found(), is(program, Vec::new()));
        let npm = Npm::with(&of_a_script(SCRIPT));
        assert!(matches!(npm.found(), AgentFile::OfNoKnownForm(_)));
        let node = npm.0.path().join("node.exe");
        fs::write(&node, "node").unwrap();
        let script = npm.0.path().join(SCRIPT);
        assert_eq!(npm.found(), is(node, vec![script.into()]));
    }

    #[test]
    fn a_file_that_says_anything_else_is_not_read_as_one_of_npm() {
        for shim in [
            format!("{}echo more\n", of_a_program(PROGRAM)),
            of_a_program(PROGRAM).replace("@ECHO off", "@ECHO on"),
            of_a_program(r"..\claude.exe"),
            of_a_program(r"%TEMP%\claude.exe"),
            of_a_program(SCRIPT),
            of_a_program("not-there.exe"),
            "@\"C:\\claude.exe\" %*\n".to_owned(),
            String::new(),
        ] {
            let found = Npm::with(&shim).found();
            assert!(matches!(found, AgentFile::OfNoKnownForm(_)), "{shim}");
        }
    }

    #[test]
    fn the_first_folder_that_has_one_decides() {
        let (first, second) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let folders = [first.path().to_path_buf(), second.path().to_path_buf()];
        assert_eq!(find("agent", &folders), AgentFile::NotThere);
        for folder in [&second, &first] {
            let program = folder.path().join("agent.exe");
            fs::write(&program, "").unwrap();
            let arguments = Vec::new();
            assert_eq!(
                find("agent", &folders),
                AgentFile::Is { program, arguments }
            );
        }
    }
}
