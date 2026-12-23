use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

#[cfg(unix)]
use crate::acp::session::agent_process;
#[cfg(unix)]
use crate::child_process::process_key::ProcessKey;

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
    #[cfg(unix)]
    key: ProcessKey,
}

impl Attempt {
    /// On Unix the attempt leads a process group: `claude` may be a script that starts the real one,
    /// which would go on waiting for the browser after a stop of the script. Windows keeps a plain
    /// child, since a job would take the browser with it; `sign_in_program` starts the real one.
    fn start(command: &mut Command, config_dir: &Path) -> Result<Self, String> {
        let not_started = |err: &dyn std::fmt::Display| {
            log::warn!("acp sign-in: not started: {err}");
            "repair-failed:sign-in".to_string()
        };
        #[cfg(unix)]
        let (child, key) = agent_process::start(command).map_err(|err| not_started(&err))?;
        #[cfg(not(unix))]
        let child = command.spawn().map_err(|err| not_started(&err))?;
        Ok(Self {
            config_dir: config_dir.to_path_buf(),
            child: Mutex::new(child),
            #[cfg(unix)]
            key,
        })
    }

    fn child(&self) -> MutexGuard<'_, Child> {
        self.child.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn end(&self) {
        // Before the child's lock, which the waiting thread needs to see its process go.
        #[cfg(unix)]
        if let Err(err) = agent_process::terminate_tree(self.key) {
            log::warn!("acp sign-in: {err}");
        }
        let mut child = self.child();
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// A sign-in the person makes in the browser. It stays in `RUNNING` until its outcome, the mark
/// included, is on disk.
#[must_use]
pub(crate) struct SignIn(Arc<Attempt>);

impl SignIn {
    fn begin(command: &mut Command, config_dir: &Path) -> Result<Self, String> {
        let mut slot = running();
        if slot.is_some() {
            return Err("repair-failed:sign-in-running".to_string());
        }
        let attempt = Arc::new(Attempt::start(command, config_dir)?);
        *slot = Some(Arc::clone(&attempt));
        Ok(Self(attempt))
    }

    /// Waits for the person. `Ok` only once the login is in the folder and its mark beside it.
    pub(crate) fn wait(self) -> Result<(), String> {
        self.wait_within(SIGN_IN_TIMEOUT)
    }

    fn wait_within(self, limit: Duration) -> Result<(), String> {
        let attempt = &self.0;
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
                    return std::fs::write(mark_path(&attempt.config_dir), b"")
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
}

impl Drop for SignIn {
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
/// read it. Output is never read: it names the account.
pub(crate) fn begin_sign_in(
    cli: &Path,
    config_dir: &Path,
    path_env: &str,
) -> Result<SignIn, String> {
    SignIn::begin(&mut sign_in_command(cli, config_dir, path_env), config_dir)
}

/// The attempt was ended and is not over: its login could still arrive.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct StillRunning;

/// Ends an attempt still waiting on the browser and returns once it is over: one that had just
/// succeeded has then written its mark, and no login of it arrives later.
pub(crate) fn stop_sign_in() -> Result<(), StillRunning> {
    let Some(attempt) = running().clone() else {
        return Ok(());
    };
    attempt.end();
    let (_slot, waited) = ENDED
        .wait_timeout_while(running(), STOP_WAIT, |slot| {
            slot.as_ref()
                .is_some_and(|held| Arc::ptr_eq(held, &attempt))
        })
        .unwrap_or_else(PoisonError::into_inner);
    if waited.timed_out() {
        Err(StillRunning)
    } else {
        Ok(())
    }
}

/// As [`stop_sign_in`], for an attempt made in `config_dir` alone.
pub(crate) fn stop_sign_in_for(config_dir: &Path) -> Result<(), StillRunning> {
    if is_running(config_dir) {
        stop_sign_in()
    } else {
        Ok(())
    }
}

/// Claude Code's arguments for a subscription sign-in in a browser.
const SIGN_IN_ARGS: [&str; 3] = ["auth", "login", "--claudeai"];
/// The variable that points the sign-in at the app's folder.
pub(crate) const SIGN_IN_FOLDER_ENV: &str = "CLAUDE_CONFIG_DIR";

/// npm's `claude.cmd` starts the real program as a child, which would go on waiting for the browser
/// after a stop of the script and hold a file Remove must delete.
#[cfg(windows)]
fn sign_in_program(cli: &Path) -> PathBuf {
    let is_script = cli
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("claude.cmd"));
    let program = cli.with_file_name("node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe");
    if is_script && starts_as_a_windows_program(&program) {
        program
    } else {
        cli.to_path_buf()
    }
}

/// npm leaves a text file in the program's place when its download was refused.
#[cfg(windows)]
fn starts_as_a_windows_program(file: &Path) -> bool {
    use std::io::Read;

    let mut start = [0; 2];
    std::fs::File::open(file)
        .and_then(|mut file| file.read_exact(&mut start))
        .is_ok()
        && start == *b"MZ"
}

/// The one sign-in command: the setup sheet shows it and `begin_sign_in` runs it.
pub(crate) fn sign_in_command(cli: &Path, config_dir: &Path, path_env: &str) -> Command {
    #[cfg(windows)]
    let cli = &sign_in_program(cli);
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

/// One test at a time holds an attempt: they share the one slot, and `cargo test` runs them on
/// threads of one process.
#[cfg(all(test, unix))]
pub(crate) static TEST_ATTEMPTS: Mutex<()> = Mutex::new(());

#[cfg(all(test, unix))]
pub(crate) mod tests;
