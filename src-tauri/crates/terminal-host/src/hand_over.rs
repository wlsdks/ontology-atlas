//! What Claude Code is handed for one run: a settings file, which it puts over the person's settings field
//! by field. It names a status line, which takes the four figures of how much of a plan is used and then
//! runs the person's own on the same data, so only the command is Atlas's; and the hooks that report the
//! conversation ([`crate::talk`]), which run beside theirs.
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

use serde_json::{Map, Value, json};
use tempfile::TempDir;

use crate::composed_folder::composed;
use crate::opening::{Limit, StatusLine, Tell, Usage};
use crate::own_claude::{CLAUDE_ITSELF, what_is_on_the_path, whose};
use crate::ruled_run::RuledRun;
use crate::talk::HookDoor;

const FOLDER_PREFIX: &str = "atlas-run-";
/// That of 2.17 and before, whose crash may have left one.
const EARLIER_PREFIX: &str = "atlas-status-line-";
const SETTINGS_FILE: &str = "settings.json";
/// The servers of a [`RuledRun`], with what they are reached by. It is in this folder alone.
pub(crate) const SERVERS_FILE: &str = "servers.json";
pub(crate) const INSTRUCTIONS_FILE: &str = "instructions.txt";
const FIGURES: &str = "figures";
const LONGEST_FIGURES: u64 = 200;
/// No window is longer than a week, and the clocks of two computers differ.
const LONGEST_WINDOW: Duration = Duration::from_hours(8 * 24);
/// Claude Code draws its status line within a second of its start.
const DRAWN_BY: Duration = Duration::from_secs(10);

/// The line's variable for the settings file.
pub(crate) const SETTINGS: &str = "ATLAS_SETTINGS";

/// Whether the file is handed over: only where Claude Code itself opens. Of two settings it takes the
/// last, so one the person brings would be lost, and what it forbids with it. On the terminal's own
/// account no startup file may have named a folder either, whose status line Atlas did not read.
pub(crate) fn decides(has_account: bool) -> String {
    let whose = if has_account {
        what_is_on_the_path()
    } else {
        whose()
    };
    format!(
        r#"atlas_settings=; [ "{whose}" = {CLAUDE_ITSELF} ] && atlas_settings=$ATLAS_SETTINGS; unset ATLAS_SETTINGS; "#
    )
}
pub(crate) const OPTION: &str = r#" ${atlas_settings:+"--settings=$atlas_settings"}"#;

/// Reads the data in the shell itself, as a program for each figure would run several times a second.
/// A `"` inside a text of the data has a `\` before it, so none of these names is found in one.
///
/// The person's line gets the data first, to the last byte, and never waits. A line that reads none of it
/// ends that `printf`, in a shell of its own: this one would write what is left into the figures. Each figure is cut to digits and a point. They
/// are written when they are new, or when the conversation grew since: a line that is drawn again and
/// again without an answer must not make them look fresh. Nothing is written of a conversation outside the
/// account's folder: the person's shell opened another account than Atlas shows.
const TAKES: &str = r#"exec 2>/dev/null; atlas_data=$(/bin/cat; echo .); atlas_data=${atlas_data%.}; (printf '%s' "$atlas_data"); umask 077
atlas_figure() { atlas_part=${atlas_data#*"\"$1\":{"}; [ "$atlas_part" != "$atlas_data" ] || atlas_part=; atlas_part=${atlas_part%%\}*}; atlas_one=${atlas_part#*"\"$2\":"}; [ "$atlas_one" != "$atlas_part" ] || atlas_one=; atlas_one=${atlas_one%%[!0-9.]*}; atlas_new="$atlas_new ${atlas_one:--}"; }
case $atlas_data in
*'"rate_limits":{'*) atlas_new=figures; atlas_figure five_hour used_percentage; atlas_figure five_hour resets_at; atlas_figure seven_day used_percentage; atlas_figure seven_day resets_at ;;
*'"total_api_duration_ms":0,'*) atlas_new=waiting ;;
*) atlas_new=none ;;
esac
case $atlas_data in *"\"transcript_path\":\"$atlas_in/projects/"*) ;; *) exit ;; esac
atlas_talk=${atlas_data#*'"transcript_path":"'}; atlas_talk=${atlas_talk%%'"'*}
atlas_old=; IFS= read -r atlas_old < "$atlas_to"
if [ "$atlas_new" != "$atlas_old" ] || [ ! -e "$atlas_talk" ] || [ "$atlas_talk" -nt "$atlas_to" ]; then printf '%s\n' "$atlas_new" > "$atlas_to"; fi"#;

/// The two stand in a pipeline, so the person's command is read by the shell Claude Code gives it, with
/// the data on its input, and its status is the line's. A command that shell cannot read fails alone.
fn command(figures: &Path, account: &Path, own: Option<&str>) -> Option<String> {
    let quoted = |text: &str| format!("'{}'", text.replace('\'', r"'\''"));
    let figures = quoted(figures.to_str()?);
    // As it stands within the data, without the two quotes around it.
    let account = json!(composed(account)?).to_string();
    let account = quoted(account.strip_prefix('"')?.strip_suffix('"')?);
    let own = quoted(own.unwrap_or(":"));
    Some(format!(
        "{{ atlas_to={figures}; atlas_in={account}; {TAKES}\n}} | eval {own}"
    ))
}

struct Held {
    figures: PathBuf,
    /// Locked as long as this Atlas runs, so [`clear_left`] knows the folder for one in use.
    _settings: File,
    /// Is removed as this is dropped.
    _folder: TempDir,
}

/// What the folder holds beside what Atlas always puts there.
#[derive(Default)]
struct Contents {
    settings: Map<String, Value>,
    beside: Vec<(&'static str, Vec<u8>)>,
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
    /// The variable is for the shell whose line has [`decides`].
    pub(crate) fn new(
        line: Option<&StatusLine>,
        hear: Option<impl FnOnce(&Path) -> io::Result<HookDoor>>,
        account: Option<&Path>,
        home: &Path,
    ) -> io::Result<(Self, (&'static str, OsString))> {
        if line.is_none() && hear.is_none() {
            return Err(io::ErrorKind::NotFound.into());
        }
        let opens_in = account.map_or_else(|| home.join(".claude"), Path::to_path_buf);
        Self::filled(own_folder()?, Contents::default(), line, hear, &opens_in)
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
        let rules = (run.rules)(&spelled).ok_or(io::ErrorKind::InvalidFilename)?;
        let servers = json!({ "mcpServers": run.servers.0 });
        let mut beside = vec![(SERVERS_FILE, serde_json::to_vec(&servers)?)];
        if let Some(instructions) = &run.instructions {
            beside.push((INSTRUCTIONS_FILE, instructions.clone().into_bytes()));
        }
        let contents = Contents {
            settings: rules,
            beside,
        };
        let opens_in = home.join(".claude");
        let made = Self::filled(folder, contents, line, Some(hear), &opens_in)?;
        if made.0.hooks.is_none() {
            return Err(io::Error::other("nothing would hear the run"));
        }
        Ok(made)
    }

    fn filled(
        folder: TempDir,
        contents: Contents,
        line: Option<&StatusLine>,
        hear: Option<impl FnOnce(&Path) -> io::Result<HookDoor>>,
        opens_in: &Path,
    ) -> io::Result<(Self, (&'static str, OsString))> {
        let Contents {
            mut settings,
            beside,
        } = contents;
        let figures = folder.path().join(FIGURES);
        if let Some(line) = line {
            let command = command(&figures, opens_in, line.own.as_deref());
            let command = command.ok_or(io::ErrorKind::InvalidFilename)?;
            let line = json!({ "type": "command", "command": command });
            settings.insert("statusLine".into(), line);
        }
        // Without it the conversation is on the terminal alone, and all else is the same.
        let hooks = hear.and_then(|hear| hear(folder.path()).ok());
        if let Some(door) = &hooks {
            settings.insert("hooks".into(), door.hooks().clone().into());
        }
        if settings.is_empty() {
            return Err(io::ErrorKind::NotFound.into());
        }
        let file = folder.path().join(SETTINGS_FILE);
        let mut opened = new_file(&file)?;
        opened.try_lock()?;
        opened.write_all(&serde_json::to_vec(&settings)?)?;
        // Only now: what a crash leaves without the settings is never cleared.
        for (name, text) in beside {
            new_file(&folder.path().join(name))?.write_all(&text)?;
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

    /// Claude Code never drew this line, as where hooks are switched off, or was handed none.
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
