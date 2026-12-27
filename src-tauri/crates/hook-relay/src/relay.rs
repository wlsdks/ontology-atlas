use std::ffi::OsString;
use std::fs::OpenOptions;
use std::io::{self, BufRead as _, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::{FOLDER_VARIABLE, LIMIT, NOT_HEARD, NOTHING_TO_SAY};

/// Before the folder, the way, what a call is refused with, and the words that say nobody is asked by itself.
pub const WITH_ITS_FOLDER: &str = "--agent-hook";
/// The same with the folder in [`FOLDER_VARIABLE`], and the last two as [`in_plain_letters`].
pub const IN_THE_FOLDER_NAMED: &str = "--agent-hook-of-the-run";

/// A part goes out within this, so the agent goes on beside an Atlas that hangs.
const TAKEN_WITHIN: Duration = Duration::from_secs(1);
const JUDGED_WITHIN: Duration = Duration::from_secs(5);
const PART: usize = 64 * 1024;
/// Stands in a report of an agent beside the conversation. It may draw its question only once every hook of
/// it ended, so that one is told and never waited for.
const OF_A_HELPER: &[u8] = br#""agent_id":"#;
/// Says back that the answer was read.
const WAS_READ: &[u8] = b"+";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Way {
    Says,
    Asks,
    Judges,
}

impl Way {
    const fn word(self) -> &'static str {
        match self {
            Self::Says => "says",
            Self::Asks => "asks",
            Self::Judges => "judges",
        }
    }
}

struct Hook {
    /// `None` where none was named: nothing is looked for where the agent works.
    folder: Option<PathBuf>,
    way: Way,
    refusal: String,
    /// The words of a report that say its agent asks nobody by itself.
    unasked: Option<String>,
}

/// Carries one report, where the program was started for that; `None` where it was not. It ends well whatever
/// happens, or the person would be told of a hook that failed.
pub fn run(mut arguments: impl Iterator<Item = OsString>) -> Option<i32> {
    let option = arguments.next()?;
    let hook = if option == WITH_ITS_FOLDER {
        let folder = arguments.next();
        Hook::read(folder, arguments, |text| Some(text.to_owned()))
    } else if option == IN_THE_FOLDER_NAMED {
        let folder = std::env::var_os(FOLDER_VARIABLE);
        Hook::read(folder, arguments, from_plain_letters)
    } else {
        return None;
    };
    // Nothing after the option is a way: who asked for it is told by the exit alone.
    let Some(hook) = hook else {
        return Some(1);
    };
    hook.carries(&mut io::stdin().lock(), &mut io::stdout().lock());
    Some(0)
}

/// `text` in letters that every shell passes on as they are.
pub fn in_plain_letters(text: &str) -> String {
    text.bytes().map(|byte| format!("{byte:02x}")).collect()
}

fn from_plain_letters(text: &str) -> Option<String> {
    let pairs = text.as_bytes().chunks(2);
    let bytes = pairs.map(|pair| u8::from_str_radix(str::from_utf8(pair).ok()?, 16).ok());
    String::from_utf8(bytes.collect::<Option<_>>()?).ok()
}

/// What Atlas is told and what it says, as the thread that waits for it tells of them.
enum Told {
    /// A part was taken.
    Goes,
    /// All of it was.
    Sent,
    /// A whole line.
    Answer(String),
}

impl Hook {
    fn read(
        folder: Option<OsString>,
        rest: impl Iterator<Item = OsString>,
        words: impl Fn(&str) -> Option<String>,
    ) -> Option<Self> {
        let rest: Option<Vec<String>> = rest.map(|one| one.into_string().ok()).collect();
        let rest = rest?;
        let mut rest = rest.iter();
        let way = match rest.next()?.as_str() {
            "says" => Way::Says,
            "asks" => Way::Asks,
            "judges" => Way::Judges,
            _ => return None,
        };
        let refusal = match rest.next() {
            Some(refusal) => words(refusal)?,
            None => String::new(),
        };
        let unasked = match rest.next() {
            Some(unasked) => Some(words(unasked)?).filter(|unasked| !unasked.is_empty()),
            None => None,
        };
        Some(Self {
            folder: folder
                .filter(|folder| !folder.is_empty())
                .map(PathBuf::from),
            way,
            refusal,
            unasked,
        })
    }

    /// The input is read to its end first whatever comes, or the agent would write into a closed pipe.
    fn carries(&self, input: &mut dyn Read, output: &mut dyn Write) {
        let at = now();
        let mut report = Vec::new();
        let is_whole = input.read_to_end(&mut report).is_ok();
        let is_held_back = self.is_held_back(&report);
        let refuses = |output: &mut dyn Write| {
            if is_held_back {
                let _ = writeln!(output, "{}", self.refusal);
            }
        };
        let Some(folder) = self.folder.as_deref().filter(|folder| folder.is_dir()) else {
            return refuses(output);
        };
        let way = match self.way {
            Way::Asks if holds(&report, OF_A_HELPER) => Way::Says,
            way => way,
        };
        let said = is_whole.then(|| Talk::of(folder, way, &at, report));
        let Some(talk) = said.and_then(Result::ok).filter(Talk::is_sent) else {
            miss(folder, &at);
            return refuses(output);
        };
        let answer = match way {
            Way::Says => return,
            Way::Asks => talk.answer(None),
            Way::Judges => talk.answer(Some(JUDGED_WITHIN)),
        };
        match answer {
            Some(answer) if way == Way::Asks => {
                let _ = writeln!(output, "{answer}");
            }
            Some(answer) if answer == NOTHING_TO_SAY => {}
            Some(answer) if answer.starts_with('{') && answer.ends_with('}') => {
                let _ = writeln!(output, "{answer}");
            }
            _ => refuses(output),
        }
    }

    /// Whether the call goes no further where Atlas does not answer. Until the folder was looked at, the file
    /// of the limits counts as there.
    fn is_held_back(&self, report: &[u8]) -> bool {
        if self.way != Way::Judges {
            return false;
        }
        let limit = self.folder.as_deref().map(|folder| folder.join(LIMIT));
        let may_be_there = limit.is_none_or(|limit| limit.try_exists().unwrap_or(true));
        let folder_is_there = self.folder.as_deref().is_some_and(Path::is_dir);
        let nobody_is_asked = || {
            let unasked = self.unasked.as_deref();
            unasked.is_some_and(|unasked| holds(report, unasked.as_bytes()))
        };
        may_be_there || !folder_is_there || nobody_is_asked()
    }
}

fn holds(report: &[u8], words: &[u8]) -> bool {
    report.windows(words.len()).any(|part| part == words)
}

/// Seconds since 1970 with their microseconds.
fn now() -> String {
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    let now = now.unwrap_or_default();
    format!("{}.{:06}", now.as_secs(), now.subsec_micros())
}

fn miss(folder: &Path, at: &str) {
    let noted = OpenOptions::new()
        .append(true)
        .create(true)
        .open(folder.join(NOT_HEARD));
    let _ = noted.and_then(|mut noted| writeln!(noted, "{at}"));
}

/// One connection. Its thread may stand in a read or a write for good, and the end of the program ends it.
struct Talk {
    told: Receiver<Told>,
    was_read: Sender<()>,
}

impl Talk {
    fn of(folder: &Path, way: Way, at: &str, report: Vec<u8>) -> io::Result<Self> {
        let (tell, told) = channel();
        let (was_read, reads) = channel();
        let head = format!("{} {at}\n", way.word());
        let folder = folder.to_path_buf();
        thread::Builder::new()
            .name("report".into())
            .spawn(move || {
                // Whoever waits hears of a failure as the end of what it is told.
                let _ = passes(&folder, way, head.as_bytes(), &report, &tell, &reads);
            })?;
        Ok(Self { told, was_read })
    }

    fn is_sent(&self) -> bool {
        loop {
            match self.told.recv_timeout(TAKEN_WITHIN) {
                Ok(Told::Goes) => {}
                Ok(Told::Sent) => return true,
                Ok(Told::Answer(_)) | Err(_) => return false,
            }
        }
    }

    fn answer(&self, within: Option<Duration>) -> Option<String> {
        let told = match within {
            Some(within) => self.told.recv_timeout(within).ok(),
            None => self.told.recv().ok(),
        };
        let Some(Told::Answer(answer)) = told else {
            return None;
        };
        if within.is_some() && self.was_read.send(()).is_ok() {
            let _ = self.told.recv_timeout(TAKEN_WITHIN);
        }
        Some(answer)
    }
}

fn passes(
    folder: &Path,
    way: Way,
    head: &[u8],
    report: &[u8],
    tell: &Sender<Told>,
    reads: &Receiver<()>,
) -> io::Result<()> {
    let gone = |_| io::Error::from(io::ErrorKind::BrokenPipe);
    let mut atlas = connect(folder)?;
    atlas.write_all(head)?;
    for part in report.chunks(PART) {
        atlas.write_all(part)?;
        tell.send(Told::Goes).map_err(gone)?;
    }
    atlas.write_all(&[0])?;
    tell.send(Told::Sent).map_err(gone)?;
    if way == Way::Says {
        return Ok(());
    }
    let mut answer = String::new();
    let mut answers = BufReader::new(atlas);
    answers.read_line(&mut answer)?;
    // A line that was cut off counts as none.
    let Some(answer) = answer.strip_suffix('\n') else {
        return Ok(());
    };
    tell.send(Told::Answer(answer.to_owned())).map_err(gone)?;
    if reads.recv().is_ok() {
        answers.into_inner().write_all(WAS_READ)?;
        tell.send(Told::Goes).map_err(gone)?;
    }
    Ok(())
}

#[cfg(unix)]
fn connect(folder: &Path) -> io::Result<std::os::unix::net::UnixStream> {
    std::os::unix::net::UnixStream::connect(folder.join(crate::SOCKET))
}

#[cfg(windows)]
use crate::windows::connect;

#[cfg(test)]
mod tests;
