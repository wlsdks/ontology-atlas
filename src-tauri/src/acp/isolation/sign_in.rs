use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// A browser sign-in a person completes by hand; past this the attempt is abandoned.
const SIGN_IN_TIMEOUT: Duration = Duration::from_mins(10);
const SIGN_IN_POLL: Duration = Duration::from_millis(200);

/// Written into the app's folder only after a sign-in made there succeeds. Its presence is the
/// one proof the folder's login is the person's own app sign-in and not a mirrored copy, so the
/// mirror leaves that login alone; reset deletes the folder and the mark with it.
const SIGNED_IN_HERE_MARK: &str = ".atlas-signed-in-here";

/// The attempt in flight, so a second press is refused and app exit can end it.
static RUNNING: Mutex<Option<Arc<Mutex<Child>>>> = Mutex::new(None);

pub(crate) fn signed_in_here(config_dir: &Path) -> bool {
    mark_path(config_dir).is_file()
}

pub(super) fn forget_signed_in_here(config_dir: &Path) -> std::io::Result<()> {
    super::gone(std::fs::remove_file(mark_path(config_dir)))
}

fn mark_path(config_dir: &Path) -> PathBuf {
    config_dir.join(SIGNED_IN_HERE_MARK)
}

/// Claude Code's own subscription sign-in, the command `claude-agent-acp` offers its clients
/// (`auth login --claudeai`), run against the app's folder so the login lands where sessions
/// read it. Output is never read: it names the account. `Ok` only on exit 0.
pub(crate) fn sign_in_isolated(
    cli: &Path,
    config_dir: &Path,
    path_env: &str,
) -> Result<(), String> {
    sign_in_with(sign_in_command(cli, config_dir, path_env), SIGN_IN_TIMEOUT)?;
    std::fs::write(mark_path(config_dir), b"").map_err(|err| format!("repair-failed:mark:{err}"))
}

/// Ends an attempt still waiting on the browser; called on app exit.
pub(crate) fn stop_sign_in() {
    let running = RUNNING.lock().ok().and_then(|mut slot| slot.take());
    if let Some(child) = running
        && let Ok(mut child) = child.lock()
    {
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Claude Code's arguments for a subscription sign-in in a browser.
const SIGN_IN_ARGS: [&str; 3] = ["auth", "login", "--claudeai"];
/// The variable that points the sign-in at the app's folder.
pub(crate) const SIGN_IN_FOLDER_ENV: &str = "CLAUDE_CONFIG_DIR";

/// The one sign-in command: the setup sheet shows it and `sign_in_isolated` runs it.
pub(crate) fn sign_in_command(cli: &Path, config_dir: &Path, path_env: &str) -> Command {
    let mut command = Command::new(cli);
    crate::child_process::no_console::hide_console(&mut command);
    crate::child_process::working_dir::run_from_temp_dir(&mut command);
    // The session's cleared environment, or an inherited API key signs the attempt in instead.
    crate::acp::launch::runtime_environment::apply_runtime_environment(
        &mut command,
        "claude-acp",
        path_env,
    );
    command
        .args(SIGN_IN_ARGS)
        .env(SIGN_IN_FOLDER_ENV, config_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    command
}

fn sign_in_with(mut command: Command, limit: Duration) -> Result<(), String> {
    let child = {
        let mut slot = RUNNING
            .lock()
            .map_err(|_| "repair-failed:sign-in".to_string())?;
        if slot.is_some() {
            return Err("repair-failed:sign-in-running".to_string());
        }
        let child = command
            .spawn()
            .map_err(|_| "repair-failed:sign-in".to_string())?;
        let child = Arc::new(Mutex::new(child));
        *slot = Some(Arc::clone(&child));
        child
    };
    let started = Instant::now();
    let outcome = loop {
        let polled = child.lock().map(|mut child| child.try_wait());
        match polled {
            Ok(Ok(Some(status))) => {
                log::info!(
                    "acp sign-in: exit={:?} duration_ms={}",
                    status.code(),
                    started.elapsed().as_millis()
                );
                break status.success();
            }
            Ok(Ok(None)) if started.elapsed() >= limit => {
                if let Ok(mut child) = child.lock() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                log::info!("acp sign-in: abandoned after {}s", limit.as_secs());
                break false;
            }
            Ok(Ok(None)) => std::thread::sleep(SIGN_IN_POLL),
            _ => break false,
        }
    };
    if let Ok(mut slot) = RUNNING.lock() {
        // Only this attempt's entry; app exit may already have taken it.
        if slot.as_ref().is_some_and(|held| Arc::ptr_eq(held, &child)) {
            *slot = None;
        }
    }
    outcome
        .then_some(())
        .ok_or_else(|| "repair-failed:sign-in".to_string())
}

#[cfg(all(test, unix))]
mod tests;
