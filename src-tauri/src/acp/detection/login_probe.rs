use std::path::Path;

use machine_calls::program_search::real_disk;

use crate::acp::isolation::{ANSWER_WAIT, About, ask};
use crate::acp::launch::runtime_environment::apply_runtime_environment;

// Only measured login-status commands, asked of the tool as the person's terminal has it. Claude is
// not here: its chats use the sign-in of Atlas's own folder (`isolation/current_login.rs`).
pub(in crate::acp) const LOGIN_PROBE: &[(&str, &[&str])] = &[("codex-acp", &["login", "status"])];

pub(in crate::acp) fn login_probe_args(runtime_id: &str) -> Option<&'static [&'static str]> {
    LOGIN_PROBE
        .iter()
        .find(|(id, _)| *id == runtime_id)
        .map(|(_, args)| *args)
}

type RealProbe = (
    fn(&Path) -> bool,
    fn(&Path) -> Vec<String>,
    fn(&Path) -> Option<String>,
    fn(&str, &Path, &[&str], &str) -> Option<bool>,
);

fn login_probe_command(
    runtime_id: &str,
    path: &Path,
    args: &[String],
    child_path: &str,
) -> std::process::Command {
    use std::process::Command;
    let mut command = Command::new(path);
    crate::child_process::no_console::hide_console(&mut command);
    crate::child_process::working_dir::run_from_temp_dir(&mut command);
    command.args(args);
    // The rebuilt PATH, or a script such as npm's cannot find node and reads as signed out.
    apply_runtime_environment(&mut command, runtime_id, child_path);
    command
}

pub(crate) fn real_probe() -> RealProbe {
    let (is_executable, list_dir, read_text) = real_disk();
    // Login is asked of the CLI, never read from credential files.
    let login_ok =
        |runtime_id: &str, path: &Path, args: &[&str], child_path: &str| -> Option<bool> {
            let (id, cli, path_env) = (
                runtime_id.to_owned(),
                path.to_path_buf(),
                child_path.to_owned(),
            );
            let args: Vec<String> = args.iter().map(|&arg| arg.to_owned()).collect();
            ask(
                About::Terminal(path.to_path_buf()),
                move || login_probe_command(&id, &cli, &args, &path_env),
                (),
                ANSWER_WAIT,
            )
        };

    (is_executable, list_dir, read_text, login_ok)
}

#[cfg(test)]
mod tests;
