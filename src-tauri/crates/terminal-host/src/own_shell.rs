//! A line that Atlas asks something with, run by the person's own shell and with no terminal: what their startup
//! files say of a program, its account and its folders holds for it as for the agent of a terminal.

use std::os::unix::process::CommandExt as _;
use std::path::Path;
use std::process::Command;

use crate::account::Account;
use crate::agent_line::line_shell;
use crate::environment::environment;
use crate::terminals::{login_name, of_atlas};

/// What a startup file set ends no line, and what it prints of errors goes nowhere.
const BEFORE: &str = "exec 2>/dev/null; set +eux";

/// `None` where the system knows no home of the person's.
pub fn in_own_shell(line: &str, folder: &Path) -> Option<Command> {
    Some(of(&Account::of_this_person()?, line, folder))
}

fn of(account: &Account, line: &str, folder: &Path) -> Command {
    let shell = line_shell(&account.shell);
    let mut command = Command::new(&shell);
    command
        .arg0(login_name(&shell))
        .args(["-i", "-c", &format!("{BEFORE}; {line}")])
        .current_dir(folder)
        .env_clear()
        .envs(environment(account, folder, of_atlas));
    command
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn what_the_startup_files_set_holds_and_what_atlas_was_started_with_does_not() {
        for (shell, file) in [("/bin/zsh", ".zshrc"), ("/bin/bash", ".bash_profile")] {
            if !Path::new(shell).exists() {
                continue;
            }
            let home = tempfile::tempdir().unwrap();
            fs::write(home.path().join(file), "export CODEX_HOME=/own; set -e\n").unwrap();
            let account = Account {
                name: "tester".into(),
                home: home.path().into(),
                shell: shell.into(),
            };
            let line = r#"false; printf '%s|%s' "$CODEX_HOME" "${CARGO_MANIFEST_DIR-none}""#;
            let told = of(&account, line, home.path()).output().unwrap();
            assert_eq!(
                String::from_utf8_lossy(&told.stdout),
                "/own|none",
                "{shell}"
            );
        }
    }
}
