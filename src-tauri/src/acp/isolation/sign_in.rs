use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// A browser sign-in a person completes by hand; past this the attempt is abandoned.
const SIGN_IN_TIMEOUT: Duration = Duration::from_mins(10);
const SIGN_IN_POLL: Duration = Duration::from_millis(200);

/// Written into the app's folder only after a sign-in made there succeeds. Its presence is the
/// one proof the folder's login is the person's own app sign-in and not a mirrored copy, so the
/// mirror leaves that login alone; reset deletes the folder and the mark with it.
const SIGNED_IN_HERE_MARK: &str = ".atlas-signed-in-here";

/// How long a stop waits for the attempt it ended to be over; the attempt looks at its process
/// every `SIGN_IN_POLL`.
const STOP_WAIT: Duration = Duration::from_secs(2);

/// The attempt in flight, so a second press is refused, app exit and Remove can end it, and nothing
/// copies another login over it.
static RUNNING: Mutex<Option<Arc<Attempt>>> = Mutex::new(None);
static ENDED: Condvar = Condvar::new();

struct Attempt {
    config_dir: PathBuf,
    child: Mutex<Child>,
}

impl Attempt {
    fn child(&self) -> MutexGuard<'_, Child> {
        self.child.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn end(&self) {
        let mut child = self.child();
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Keeps the attempt in `RUNNING` until its outcome, the mark included, is on disk.
struct InFlight(Arc<Attempt>);

impl InFlight {
    fn begin(command: &mut Command, config_dir: &Path) -> Result<Self, String> {
        let mut slot = running();
        if slot.is_some() {
            return Err("repair-failed:sign-in-running".to_string());
        }
        let child = command
            .spawn()
            .map_err(|_| "repair-failed:sign-in".to_string())?;
        let attempt = Arc::new(Attempt {
            config_dir: config_dir.to_path_buf(),
            child: Mutex::new(child),
        });
        *slot = Some(Arc::clone(&attempt));
        Ok(Self(attempt))
    }
}

impl Drop for InFlight {
    fn drop(&mut self) {
        *running() = None;
        ENDED.notify_all();
    }
}

fn running() -> MutexGuard<'static, Option<Arc<Attempt>>> {
    RUNNING.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Whether a sign-in started here is being made for `config_dir` now.
pub(crate) fn is_running(config_dir: &Path) -> bool {
    running()
        .as_ref()
        .is_some_and(|attempt| attempt.config_dir == config_dir)
}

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
    sign_in_with(
        sign_in_command(cli, config_dir, path_env),
        config_dir,
        SIGN_IN_TIMEOUT,
    )
}

/// Ends an attempt still waiting on the browser and returns once it is over: one that had just
/// succeeded has then written its mark, and no login of it arrives later.
pub(crate) fn stop_sign_in() {
    let Some(attempt) = running().clone() else {
        return;
    };
    attempt.end();
    let _over = ENDED.wait_timeout_while(running(), STOP_WAIT, |slot| {
        slot.as_ref()
            .is_some_and(|held| Arc::ptr_eq(held, &attempt))
    });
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

fn sign_in_with(mut command: Command, config_dir: &Path, limit: Duration) -> Result<(), String> {
    let in_flight = InFlight::begin(&mut command, config_dir)?;
    let attempt = &in_flight.0;
    let started = Instant::now();
    loop {
        let polled = attempt.child().try_wait();
        match polled {
            Ok(Some(status)) => {
                log::info!(
                    "acp sign-in: exit={:?} duration_ms={}",
                    status.code(),
                    started.elapsed().as_millis()
                );
                if !status.success() {
                    break;
                }
                return std::fs::write(mark_path(config_dir), b"")
                    .map_err(|err| format!("repair-failed:mark:{err}"));
            }
            Ok(None) if started.elapsed() >= limit => {
                attempt.end();
                log::info!("acp sign-in: abandoned after {}s", limit.as_secs());
                break;
            }
            Ok(None) => std::thread::sleep(SIGN_IN_POLL),
            Err(_) => break,
        }
    }
    Err("repair-failed:sign-in".to_string())
}

/// One test at a time holds an attempt: they share the one slot, and `cargo test` runs them on
/// threads of one process.
#[cfg(all(test, unix))]
pub(crate) static TEST_ATTEMPTS: Mutex<()> = Mutex::new(());

#[cfg(all(test, unix))]
pub(super) mod tests;
