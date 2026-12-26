//! What an agent is handed for one run, as its program words it: the settings, with the status line that
//! takes the figures of how much of a plan is used and the hooks that report the conversation
//! ([`crate::talk`]), and what stands beside them.
//!
//! The file, the figures and the hooks' socket are in a folder of the terminal's own, which only this
//! account can open and which goes with the terminal.

use std::ffi::OsString;
use std::fs::{self, File, OpenOptions, Permissions};
use std::io::{self, Read, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use agent_talk::program::{FilesOfRun, Handed, StatusLineOf, TalkProgram, ToHandOver};
use serde_json::{Map, Value};
use tempfile::TempDir;

use crate::opening::{Limit, StatusLine, Tell, Usage};
use crate::ruled_run::RuledRun;
use crate::talk::HookDoor;

const FOLDER_PREFIX: &str = "atlas-run-";
/// That of 2.17 and before, whose crash may have left one.
const EARLIER_PREFIX: &str = "atlas-status-line-";
/// Named so whatever the form is in which a program reads it, as [`clear_left`] goes by the name.
const SETTINGS_FILE: &str = "settings.json";
/// The servers of a [`RuledRun`], with what they are reached by. It is in this folder alone.
const SERVERS_FILE: &str = "servers.json";
const INSTRUCTIONS_FILE: &str = "instructions.txt";
const FIGURES: &str = "figures";
const LONGEST_FIGURES: u64 = 200;
/// No window is longer than a week, and the clocks of two computers differ.
const LONGEST_WINDOW: Duration = Duration::from_hours(8 * 24);
/// A program draws its status line within a second of its start.
const DRAWN_BY: Duration = Duration::from_secs(10);

/// The line's variable for the settings file.
pub(crate) const SETTINGS: &str = "ATLAS_SETTINGS";

struct Held {
    figures: PathBuf,
    /// Locked as long as this Atlas runs, so [`clear_left`] knows the folder for one in use.
    _settings: File,
    /// Is removed as this is dropped.
    _folder: TempDir,
}

pub(crate) fn files_of(run: &RuledRun) -> FilesOfRun {
    FilesOfRun {
        settings: SETTINGS_FILE,
        servers: SERVERS_FILE,
        instructions: run.instructions.as_ref().map(|_| INSTRUCTIONS_FILE),
    }
}

/// What a run brings that no other one has.
struct Own<'a> {
    rules: Map<String, Value>,
    servers: Option<&'a Map<String, Value>>,
    instructions: Option<&'a str>,
}

#[derive(Clone, Copy)]
struct OpensIn<'a> {
    account: Option<&'a Path>,
    home: &'a Path,
}

pub(crate) struct HandedOver {
    /// None where nobody listens to the conversation, or the socket could not be made. Beside `held`,
    /// which is locked while the figures are told and written to the disk: whoever types never waits for
    /// that.
    hooks: Option<HookDoor>,
    /// None once the terminal ended.
    held: Mutex<Option<Held>>,
    /// None where no status line was handed over.
    tell: Option<Tell>,
    since: Instant,
    has_told: AtomicBool,
}

impl HandedOver {
    /// The variable is for the shell whose line looks for the settings.
    pub(crate) fn new(
        program: &dyn TalkProgram,
        line: Option<&StatusLine>,
        hear: Option<impl FnOnce(&Path) -> io::Result<HookDoor>>,
        account: Option<&Path>,
        home: &Path,
    ) -> io::Result<(Self, (&'static str, OsString))> {
        if line.is_none() && hear.is_none() {
            return Err(io::ErrorKind::NotFound.into());
        }
        let own = Own {
            rules: Map::new(),
            servers: None,
            instructions: None,
        };
        let at = OpensIn { account, home };
        Self::filled(program, own_folder()?, own, line, hear, at)
    }

    /// The same for a run whose rules stand in the file. Without the rules, the servers or the hooks it must
    /// not start, so each of them that cannot be made is an error.
    pub(crate) fn ruled(
        run: &RuledRun,
        line: Option<&StatusLine>,
        hear: impl FnOnce(&Path) -> io::Result<HookDoor>,
        home: &Path,
    ) -> io::Result<(Self, (&'static str, OsString))> {
        let folder = own_folder()?;
        let spelled = [folder.path().to_path_buf(), folder.path().canonicalize()?];
        let own = Own {
            rules: (run.rules)(&spelled).ok_or(io::ErrorKind::InvalidFilename)?,
            servers: Some(&run.servers.0),
            instructions: run.instructions.as_deref(),
        };
        let at = OpensIn {
            account: None,
            home,
        };
        let made = Self::filled(run.program, folder, own, line, Some(hear), at)?;
        if made.0.hooks.is_none() {
            return Err(io::Error::other("nothing would hear the run"));
        }
        Ok(made)
    }

    fn filled(
        program: &dyn TalkProgram,
        folder: TempDir,
        own: Own<'_>,
        line: Option<&StatusLine>,
        hear: Option<impl FnOnce(&Path) -> io::Result<HookDoor>>,
        at: OpensIn<'_>,
    ) -> io::Result<(Self, (&'static str, OsString))> {
        let figures = folder.path().join(FIGURES);
        // Without it the conversation is on the terminal alone, and all else is the same.
        let hooks = hear.and_then(|hear| hear(folder.path()).ok());
        let handed = program.handed(ToHandOver {
            rules: own.rules,
            hooks: hooks.as_ref().map(HookDoor::hooks),
            status_line: line.map(|line| StatusLineOf {
                figures: &figures,
                account: at.account,
                home: at.home,
                own: line.own.as_deref(),
            }),
            servers: own.servers,
        });
        let Handed { settings, servers } = handed.ok_or(io::ErrorKind::NotFound)?;
        let file = folder.path().join(SETTINGS_FILE);
        let mut opened = new_file(&file)?;
        opened.try_lock()?;
        opened.write_all(&settings)?;
        // Only now: what a crash leaves without the settings is never cleared.
        if let Some(servers) = servers {
            new_file(&folder.path().join(SERVERS_FILE))?.write_all(&servers)?;
        }
        if let Some(instructions) = own.instructions {
            new_file(&folder.path().join(INSTRUCTIONS_FILE))?.write_all(instructions.as_bytes())?;
        }
        let variable = (SETTINGS, file.into_os_string());
        let handed_over = Self {
            hooks,
            held: Mutex::new(Some(Held {
                figures,
                _settings: opened,
                _folder: folder,
            })),
            tell: line.map(|line| line.tell.clone()),
            since: Instant::now(),
            has_told: AtomicBool::new(false),
        };
        Ok((handed_over, variable))
    }

    fn tell(&self, held: Option<&Held>) {
        let Some(tell) = &self.tell else {
            return;
        };
        let Some(usage) = held.and_then(|held| read(&held.figures)) else {
            return;
        };
        self.has_told.store(true, Ordering::Relaxed);
        tell(usage);
    }

    pub(crate) fn hear(&self) {
        let held = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        self.tell(held.as_ref());
    }

    /// Tells what was told last and removes the folder.
    pub(crate) fn finish(&self) {
        if let Some(door) = &self.hooks {
            door.close();
        }
        let mut held = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        self.tell(held.as_ref());
        *held = None;
    }

    pub(crate) const fn hooks(&self) -> Option<&HookDoor> {
        self.hooks.as_ref()
    }

    /// The program never drew this line, as where hooks are switched off, or was handed none.
    pub(crate) fn is_silent(&self) -> bool {
        self.tell.is_none()
            || !self.has_told.load(Ordering::Relaxed) && self.since.elapsed() > DRAWN_BY
    }
}

fn own_folder() -> io::Result<TempDir> {
    tempfile::Builder::new()
        .prefix(FOLDER_PREFIX)
        .permissions(Permissions::from_mode(0o700))
        .tempdir()
}

/// For this account alone, from the moment it is there.
fn new_file(file: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true).mode(0o600).open(file)
}

/// Removes the folders in `temporary` that a crash of Atlas left. One whose file another Atlas holds locked
/// stays, and so does one without the file, which may be just begun.
pub(crate) fn clear_left(temporary: &Path) {
    let entries = fs::read_dir(temporary).into_iter().flatten().flatten();
    let ours = entries.filter(|entry| {
        let name = entry.file_name();
        let mut prefixes = [FOLDER_PREFIX, EARLIER_PREFIX].into_iter();
        let is_named_so =
            prefixes.any(|prefix| name.as_encoded_bytes().starts_with(prefix.as_bytes()));
        // The entry itself, so no link is followed.
        is_named_so && entry.file_type().is_ok_and(|kind| kind.is_dir())
    });
    for folder in ours {
        let is_left = File::open(folder.path().join(SETTINGS_FILE))
            .is_ok_and(|settings| settings.try_lock().is_ok());
        if is_left {
            let _ = fs::remove_dir_all(folder.path());
        }
    }
}

fn read(file: &Path) -> Option<Usage> {
    let mut options = OpenOptions::new();
    // A program in the terminal may have put anything here, a pipe that never ends among it.
    let flags = rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK;
    options.custom_flags(flags.bits().cast_signed());
    let file = options.read(true).open(file).ok()?;
    let read_at = file.metadata().ok()?.modified().ok()?;
    let mut text = String::new();
    file.take(LONGEST_FIGURES).read_to_string(&mut text).ok()?;
    usage(&text, read_at)
}

/// None for a line that was cut off, or is none of the three.
fn usage(text: &str, read_at: SystemTime) -> Option<Usage> {
    let mut words = text.strip_suffix('\n')?.split(' ');
    match words.next()? {
        "waiting" => Some(Usage::NoAnswer),
        "none" => Some(Usage::NotGiven),
        "figures" => {
            let mut limit = || {
                let (used, resets_at) = (words.next()?, words.next()?);
                limit(used, resets_at, read_at)
            };
            let (five_hour, weekly) = (limit(), limit());
            if five_hour.is_none() && weekly.is_none() {
                return Some(Usage::NotGiven);
            }
            Some(Usage::Figures {
                five_hour,
                weekly,
                read_at,
            })
        }
        _ => None,
    }
}

fn limit(used: &str, resets_at: &str, read_at: SystemTime) -> Option<Limit> {
    let percent: f64 = used.parse().ok()?;
    let resets_at = UNIX_EPOCH.checked_add(Duration::from_secs(resets_at.parse().ok()?))?;
    let is_a_window = resets_at <= read_at.checked_add(LONGEST_WINDOW)?;
    (is_a_window && (0.0..=1000.0).contains(&percent)).then_some(Limit { percent, resets_at })
}

#[cfg(test)]
mod tests;
