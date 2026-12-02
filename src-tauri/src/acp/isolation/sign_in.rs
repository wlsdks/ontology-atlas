use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// A browser sign-in a person completes by hand; past this the attempt is abandoned.
pub(crate) const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const SIGN_IN_POLL: Duration = Duration::from_millis(200);

/// Claude Code's own subscription sign-in, the command `claude-agent-acp` offers its clients
/// (`auth login --claudeai`), run against the app's folder so the login lands where sessions
/// read it. Output is never read: it names the account. `true` only on exit 0.
pub(crate) fn sign_in_isolated(cli: &Path, config_dir: &Path, path_env: &str) -> bool {
    sign_in_with(sign_in_command(cli, config_dir, path_env), SIGN_IN_TIMEOUT)
}

fn sign_in_command(cli: &Path, config_dir: &Path, path_env: &str) -> Command {
    let mut command = Command::new(cli);
    crate::child_process::no_console::hide_console(&mut command);
    crate::child_process::working_dir::run_from_temp_dir(&mut command);
    command
        .args(["auth", "login", "--claudeai"])
        .env("PATH", path_env)
        .env("CLAUDE_CONFIG_DIR", config_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    command
}

fn sign_in_with(mut command: Command, limit: Duration) -> bool {
    let started = Instant::now();
    let Ok(mut child) = command.spawn() else {
        log::info!("acp sign-in: spawn failed");
        return false;
    };
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                log::info!(
                    "acp sign-in: exit={:?} duration_ms={}",
                    status.code(),
                    started.elapsed().as_millis()
                );
                return status.success();
            }
            Ok(None) if started.elapsed() >= limit => {
                let _ = child.kill();
                let _ = child.wait();
                log::info!("acp sign-in: abandoned after {}s", limit.as_secs());
                return false;
            }
            Ok(None) => std::thread::sleep(SIGN_IN_POLL),
            Err(_) => return false,
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn a_sign_in_counts_only_when_the_command_exits_zero() {
        assert!(sign_in_with(
            Command::new("/usr/bin/true"),
            Duration::from_secs(5)
        ));
        assert!(!sign_in_with(
            Command::new("/usr/bin/false"),
            Duration::from_secs(5)
        ));
    }

    #[test]
    fn a_sign_in_nobody_finishes_is_abandoned_at_its_limit() {
        let mut sleeper = Command::new("/bin/sleep");
        sleeper.arg("30");
        assert!(!sign_in_with(sleeper, Duration::from_millis(300)));
    }

    #[test]
    fn the_sign_in_runs_against_the_app_folder_and_reads_no_output() {
        let command = sign_in_command(
            Path::new("/opt/claude"),
            Path::new("/app/agent-config/claude-acp"),
            "/bin",
        );
        let args: Vec<_> = command
            .get_args()
            .map(|arg| arg.to_string_lossy().to_string())
            .collect();
        assert_eq!(args, ["auth", "login", "--claudeai"]);
        let config = command
            .get_envs()
            .find(|(key, _)| *key == "CLAUDE_CONFIG_DIR")
            .and_then(|(_, value)| value.map(|value| value.to_string_lossy().to_string()));
        assert_eq!(config.as_deref(), Some("/app/agent-config/claude-acp"));
    }
}
