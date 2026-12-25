use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

#[cfg(unix)]
use crate::acp::session::agent_process;
#[cfg(unix)]
use machine_calls::process_key::ProcessKey;

/// A browser sign-in a person completes by hand; past this the attempt is abandoned.
const SIGN_IN_TIMEOUT: Duration = Duration::from_mins(10);
const SIGN_IN_POLL: Duration = Duration::from_millis(200);

/// Written into the app's folder only after a sign-in made there succeeds. Its presence is the
/// one proof the folder's login is the person's own app sign-in and not a copy an earlier Atlas
/// made, so nothing but Remove or Reconnect deletes that login, and the mark with it.
const SIGNED_IN_HERE_MARK: &str = ".atlas-signed-in-here";

/// How long a stop waits for the attempt it ended to be over; the attempt looks at its process
/// every `SIGN_IN_POLL`.
const STOP_WAIT: Duration = Duration::from_secs(2);

/// The attempt in flight, so a second one is refused and app exit and Remove can end it; and every press that may still make one, the oldest first.
static SLOT: Mutex<Slot> = Mutex::new(Slot {
    presses: Vec::new(),
    attempt: None,
});
static ENDED: Condvar = Condvar::new();

struct Slot {
    presses: Vec<Arc<Press>>,
    attempt: Option<Arc<Attempt>>,
}

struct Press {
    config_dir: PathBuf,
    ended: AtomicBool,
}

/// What a press whose sign-in was ended before the browser opened answers, as one ended after.
const NOT_SIGNED_IN: &str = "repair-failed:sign-in";

/// The person's press, from its first instant. The checks before the browser may take seconds, and
/// a Cancel, a Remove or a quit in that time ends this press as it ends an open page.
#[must_use]
pub(crate) struct SignInPress(Arc<Press>);

impl SignInPress {
    pub(crate) fn now(config_dir: &Path) -> Self {
        let press = Arc::new(Press {
            config_dir: config_dir.to_path_buf(),
            ended: AtomicBool::new(false),
        });
        slot().presses.push(Arc::clone(&press));
        Self(press)
    }

    fn still_wanted(&self) -> Result<(), String> {
        if self.0.ended.load(Ordering::SeqCst) {
            Err(NOT_SIGNED_IN.to_string())
        } else {
            Ok(())
        }
    }

    /// The newest press gets the page: the attempt of an older one ends, and one that has not
    /// reached the browser yet opens none.
    pub(crate) fn take_the_place(&self) -> Result<(), String> {
        let attempt = {
            let slot = slot();
            self.still_wanted()?;
            for older in &slot.presses {
                if Arc::ptr_eq(older, &self.0) {
                    break;
                }
                older.ended.store(true, Ordering::SeqCst);
            }
            slot.attempt.clone()
        };
        end_and_wait(attempt).map_err(|StillRunning| "repair-failed:sign-in-running".to_string())
    }

    /// Claude Code's own sign-in, the way the person chose, run against the app's folder so the login
    /// lands where sessions read it. Output is never read: it names the account.
    pub(crate) fn begin(
        self,
        cli: &Path,
        way: SignInWay,
        path_env: &str,
    ) -> Result<SignIn, String> {
        let mut command = sign_in_command(cli, way, &self.0.config_dir, path_env);
        self.begin_with(&mut command)
    }

    fn begin_with(self, command: &mut Command) -> Result<SignIn, String> {
        let mut slot = slot();
        self.still_wanted()?;
        if slot.attempt.is_some() {
            return Err("repair-failed:sign-in-running".to_string());
        }
        let attempt = Arc::new(Attempt::start(command, &self.0.config_dir)?);
        slot.attempt = Some(Arc::clone(&attempt));
        drop(slot);
        Ok(SignIn {
            attempt,
            _press: self,
        })
    }
}

impl Drop for SignInPress {
    fn drop(&mut self) {
        slot().presses.retain(|press| !Arc::ptr_eq(press, &self.0));
    }
}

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

/// A sign-in the person makes in the browser. It stays in `SLOT` until its outcome, the mark
/// included, is on disk.
#[must_use]
pub(crate) struct SignIn {
    attempt: Arc<Attempt>,
    _press: SignInPress,
}

impl SignIn {
    /// Waits for the person. `Ok` only once the login is in the folder and its mark beside it.
    pub(crate) fn wait(self) -> Result<(), String> {
        self.wait_within(SIGN_IN_TIMEOUT)
    }

    fn wait_within(self, limit: Duration) -> Result<(), String> {
        let attempt = &self.attempt;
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
                    return mark_signed_in_here(&attempt.config_dir)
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
        Err(NOT_SIGNED_IN.to_string())
    }
}

impl Drop for SignIn {
    fn drop(&mut self) {
        slot().attempt = None;
        ENDED.notify_all();
    }
}

fn slot() -> MutexGuard<'static, Slot> {
    SLOT.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Whether a browser sign-in is open for `config_dir` now.
#[cfg(all(test, unix))]
pub(crate) fn is_running(config_dir: &Path) -> bool {
    slot()
        .attempt
        .as_ref()
        .is_some_and(|attempt| attempt.config_dir == config_dir)
}

/// Whether the person pressed Sign in for `config_dir` and its outcome is still to come, the time
/// before the browser opens included.
pub(crate) fn is_under_way(config_dir: &Path) -> bool {
    let slot = slot();
    slot.attempt
        .as_ref()
        .is_some_and(|attempt| attempt.config_dir == config_dir)
        || slot
            .presses
            .iter()
            .any(|press| press.config_dir == config_dir && !press.ended.load(Ordering::SeqCst))
}

pub(crate) fn signed_in_here(config_dir: &Path) -> bool {
    mark_path(config_dir).is_file()
}

/// Makes the mark, or leaves one already there with the bytes a newer Atlas may have put in it.
fn mark_signed_in_here(config_dir: &Path) -> std::io::Result<()> {
    std::fs::File::options()
        .create(true)
        .append(true)
        .open(mark_path(config_dir))
        .map(drop)
}

pub(super) fn forget_signed_in_here(config_dir: &Path) -> std::io::Result<()> {
    super::gone(std::fs::remove_file(mark_path(config_dir)))
}

pub(super) fn mark_path(config_dir: &Path) -> PathBuf {
    config_dir.join(SIGNED_IN_HERE_MARK)
}

/// The attempt was ended and is not over: its login could still arrive.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct StillRunning;

/// Ends every sign-in: an attempt still waiting on the browser, and a press that has not opened it
/// yet. Returns once the attempt is over: one that had just succeeded has then written its mark, and
/// no login of it arrives later.
pub(crate) fn stop_sign_in() -> Result<(), StillRunning> {
    stop_where(|_| true)
}

/// As [`stop_sign_in`], for `config_dir` alone.
pub(crate) fn stop_sign_in_for(config_dir: &Path) -> Result<(), StillRunning> {
    stop_where(|dir| dir == config_dir)
}

fn stop_where(ends: impl Fn(&Path) -> bool) -> Result<(), StillRunning> {
    let attempt = {
        let slot = slot();
        for press in slot.presses.iter().filter(|press| ends(&press.config_dir)) {
            press.ended.store(true, Ordering::SeqCst);
        }
        slot.attempt
            .clone()
            .filter(|attempt| ends(&attempt.config_dir))
    };
    end_and_wait(attempt)
}

fn end_and_wait(attempt: Option<Arc<Attempt>>) -> Result<(), StillRunning> {
    let Some(attempt) = attempt else {
        return Ok(());
    };
    attempt.end();
    let (_slot, waited) = ENDED
        .wait_timeout_while(slot(), STOP_WAIT, |slot| {
            slot.attempt
                .as_ref()
                .is_some_and(|held| Arc::ptr_eq(held, &attempt))
        })
        .unwrap_or_else(PoisonError::into_inner);
    if waited.timed_out() {
        Err(StillRunning)
    } else {
        Ok(())
    }
}

/// The ways that sign in Atlas's own folder and nothing else. The person picks one; none is the default
/// here, since only they know which account pays. `claude auth login --console` is left out: it signs in
/// the whole computer and can end its subscription sign-in, so people make that one in a terminal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum SignInWay {
    /// A Claude subscription.
    Plan,
    /// The organization's own sign-in.
    Sso,
}

impl SignInWay {
    pub(crate) const ALL: [Self; 2] = [Self::Plan, Self::Sso];

    fn flag(self) -> &'static str {
        match self {
            Self::Plan => "--claudeai",
            Self::Sso => "--sso",
        }
    }
}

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

/// The one sign-in command: the setup sheet shows it and [`SignInPress::begin`] runs it.
pub(crate) fn sign_in_command(
    cli: &Path,
    way: SignInWay,
    config_dir: &Path,
    path_env: &str,
) -> Command {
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
        .args(["auth", "login", way.flag()])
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

#[cfg(test)]
mod bindings_tests;
