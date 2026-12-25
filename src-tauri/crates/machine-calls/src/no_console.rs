//! A Windows GUI app's console children open a console window of their own,
//! one flash per curl, git or node call. Every spawn goes through
//! `hide_console`; elsewhere it does nothing.

use std::process::Command;

/// `CREATE_NO_WINDOW`: the child runs without a console window.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn hide_console(command: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

#[cfg(test)]
mod tests {
    use super::hide_console;
    use std::process::Command;

    #[test]
    #[expect(
        clippy::disallowed_methods,
        reason = "the test waits for the program it started; the runner ends one that hangs"
    )]
    fn a_hidden_child_still_runs_and_reports_its_output() {
        #[cfg(windows)]
        let mut command = {
            let mut c = Command::new("cmd");
            c.args(["/C", "echo hidden"]);
            c
        };
        #[cfg(not(windows))]
        let mut command = {
            let mut c = Command::new("sh");
            c.args(["-c", "echo hidden"]);
            c
        };
        let output = hide_console(&mut command).output().unwrap();
        assert!(output.status.success());
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "hidden");
    }
}
