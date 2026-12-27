use std::collections::HashMap;
use std::io::{self, BufRead, Read as _, Write};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::task::Poll;
use std::time::{Duration, Instant};

use hand_rules::acts::HandAct;
use hand_rules::names::{AppCopy, BundleId, SERVER};
use hand_rules::seen::{ActSeen, LookSeen};
use hand_rules::shut::{Declares, shut_for};
use hand_rules::wire::{
    Ask, AskOf, Hello, HelperLine, Note, Permission, Told, ToldOf, VERSION, Why,
};

use crate::progress::{Begins, CalledBack, Progress};
use crate::seen::cannot_tell;

/// So long without an ask, and the helper is gone and the apps are as they were found.
pub(crate) const RESTS_AFTER: Duration = Duration::from_secs(60);
const LOOKS_WHO_IS_IN_FRONT_EVERY: Duration = Duration::from_millis(250);
/// More than any ask needs; one without an end would fill the memory.
const LONGEST_LINE: u64 = 1024 * 1024;

/// What the talk needs of the Mac.
pub(crate) trait Apps {
    /// Without an app macOS asks the person, and puts the helper in its list.
    fn permission(&mut self, app: Option<&BundleId>, prompts: bool) -> Permission;
    fn look(&mut self, app: &AppCopy, requirement: &str) -> Result<(String, LookSeen), Why>;
    fn act(
        &mut self,
        app: &AppCopy,
        requirement: &str,
        act: &HandAct,
        while_in_front: bool,
    ) -> Result<(String, ActSeen), Why>;
    /// Whether each app it has a hand on is the one the person uses now.
    fn in_front(&mut self) -> Vec<(BundleId, bool)>;
}

enum Heard {
    Ask(Ask),
    End,
}

/// The talk with Atlas. A thread of its own hears the asks, so that a stop is answered while an act
/// is under way; everything else is done in turn on the thread that calls [`Talk::answer_all`].
pub(crate) struct Talk<Out> {
    heard: Receiver<Heard>,
    ends: Sender<Heard>,
    out: Arc<Mutex<Out>>,
    progress: Arc<Progress>,
}

impl<Out: Write + Send + 'static> Talk<Out> {
    /// Says hello and listens. `came_from_atlas` is asked for each line after it was read.
    pub(crate) fn begin(
        mut input: impl BufRead + Send + 'static,
        out: Out,
        progress: Arc<Progress>,
        came_from_atlas: impl Fn() -> bool + Send + 'static,
    ) -> io::Result<Self> {
        let out = Arc::new(Mutex::new(out));
        let hello = Hello {
            v: VERSION,
            hello: SERVER.to_owned(),
            build: env!("ATLAS_APP_VERSION").to_owned(),
        };
        tell(&out, &HelperLine::Hello(hello))?;
        let (ends, heard) = channel();
        let talk = Self {
            heard,
            ends: ends.clone(),
            out: Arc::clone(&out),
            progress: Arc::clone(&progress),
        };
        std::thread::spawn(move || {
            let mut last = None;
            while let Some(ask) = next_ask(&mut input, &mut last) {
                if !came_from_atlas() {
                    break;
                }
                let stopped = match ask.what {
                    AskOf::Stop {} => Some(progress.stop(ask.id)),
                    AskOf::CallBack { act } => {
                        let was = progress.calls_back(act);
                        let why = Why::Stopped;
                        if was == CalledBack::Waited
                            && answer(&out, act, ToldOf::Refused { why }).is_err()
                        {
                            break;
                        }
                        Some((was == CalledBack::HasGoneOut).then_some(act))
                    }
                    _ => None,
                };
                if let Some(sent) = stopped
                    && answer(&out, ask.id, ToldOf::Stopped { sent }).is_err()
                {
                    break;
                }
                if ends.send(Heard::Ask(ask)).is_err() {
                    return;
                }
            }
            progress.closes();
            let _ = ends.send(Heard::End);
        });
        Ok(talk)
    }

    /// Asked by macOS to end, the talk is over as if Atlas had closed it. It listens once this returns.
    pub(crate) fn ends_on_a_signal(&self) -> io::Result<()> {
        use tokio::signal::unix::{SignalKind, signal};

        let waits = tokio::runtime::Builder::new_current_thread()
            .enable_io()
            .build()?;
        let mut signals = {
            let _within = waits.enter();
            [
                signal(SignalKind::terminate())?,
                signal(SignalKind::interrupt())?,
                signal(SignalKind::hangup())?,
            ]
        };
        let (ends, progress) = (self.ends.clone(), Arc::clone(&self.progress));
        std::thread::spawn(move || {
            waits.block_on(std::future::poll_fn(|cx| {
                let came = signals
                    .iter_mut()
                    .any(|signal| signal.poll_recv(cx).is_ready());
                if came { Poll::Ready(()) } else { Poll::Pending }
            }));
            progress.closes();
            let _ = ends.send(Heard::End);
        });
        Ok(())
    }

    /// Answers until the talk is over or nothing was asked for `rests_after`. The act under way is brought to
    /// its end; dropping `apps` afterwards puts the windows back.
    pub(crate) fn answer_all(
        &mut self,
        apps: &mut impl Apps,
        rests_after: Duration,
    ) -> io::Result<()> {
        let mut told = HashMap::new();
        let mut asked_last = Instant::now();
        while asked_last.elapsed() < rests_after {
            match self.heard.recv_timeout(LOOKS_WHO_IS_IN_FRONT_EVERY) {
                Ok(Heard::Ask(Ask { id, what })) => {
                    if let Some(what) = self.done(apps, id, &what) {
                        answer(&self.out, id, what)?;
                    }
                    self.progress.ends();
                    asked_last = Instant::now();
                }
                Err(RecvTimeoutError::Timeout) => {}
                Ok(Heard::End) | Err(RecvTimeoutError::Disconnected) => break,
            }
            for (app, is) in apps.in_front() {
                if told.insert(app.clone(), is).unwrap_or(false) != is {
                    tell(&self.out, &HelperLine::Note(Note::InFront { app, is }))?;
                }
            }
        }
        self.progress.closes();
        Ok(())
    }

    /// `None` for what was answered as it came.
    fn done(&self, apps: &mut impl Apps, id: u64, what: &AskOf) -> Option<ToldOf> {
        let refused = |why| ToldOf::Refused { why };
        let app = match what {
            AskOf::Permission { app, .. } => app.as_ref(),
            AskOf::Look { app, .. } | AskOf::Act { app, .. } => Some(app),
            AskOf::Stop {} | AskOf::CallBack { .. } => return None,
        };
        // Atlas has asked the same before; the helper does not take its word for it.
        if app.is_some_and(|app| shut_for(&app.id, Declares::default()).is_some()) {
            return Some(refused(Why::Never));
        }
        let done = match what {
            AskOf::Permission { app, prompts } => Ok(ToldOf::Permission {
                is: apps.permission(app.as_ref().map(|app| &app.id), *prompts),
            }),
            AskOf::Look { app, requirement } => apps
                .look(app, requirement)
                .map(|(text, look)| ToldOf::Look { text, look }),
            AskOf::Act {
                app,
                requirement,
                act,
                while_in_front,
            } => {
                match self.progress.begins(id) {
                    Begins::Now => match apps.act(app, requirement, act, *while_in_front) {
                        Ok((text, seen)) => Ok(ToldOf::Act { text, seen }),
                        // The app may have done it and given an error for it: "refused" would say that
                        // nothing was sent.
                        Err(_) if self.progress.has_gone_out() => Ok(ToldOf::Act {
                            text: String::new(),
                            seen: cannot_tell(
                                apps.look(app, requirement).ok().map(|(_, look)| look),
                            ),
                        }),
                        Err(why) => Err(why),
                    },
                    Begins::Not => Err(Why::Stopped),
                    Begins::NotAndIsAnswered => return None,
                }
            }
            AskOf::Stop {} | AskOf::CallBack { .. } => return None,
        };
        Some(done.unwrap_or_else(refused))
    }
}

/// `None` at the end, and at a line that is no ask or is numbered no higher than the one before.
fn next_ask(input: &mut impl BufRead, last: &mut Option<u64>) -> Option<Ask> {
    let mut line = Vec::new();
    input
        .by_ref()
        .take(LONGEST_LINE)
        .read_until(b'\n', &mut line)
        .ok()?;
    let ask: Ask = serde_json::from_slice(line.strip_suffix(b"\n")?).ok()?;
    let grows = last.is_none_or(|last| ask.id > last);
    *last = Some(ask.id);
    grows.then_some(ask)
}

fn answer(out: &Mutex<impl Write>, id: u64, what: ToldOf) -> io::Result<()> {
    tell(out, &HelperLine::Told(Told { id, what }))
}

fn tell(out: &Mutex<impl Write>, line: &HelperLine) -> io::Result<()> {
    let mut text = serde_json::to_vec(line)?;
    text.push(b'\n');
    let mut out = out.lock().unwrap_or_else(PoisonError::into_inner);
    out.write_all(&text)?;
    out.flush()
}

#[cfg(test)]
mod tests;
