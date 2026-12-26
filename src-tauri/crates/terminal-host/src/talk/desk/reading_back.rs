//! Whether the hook of a call read what it was answered. It says so back, and one that does not is heard
//! beside all others: the next call waits for none of them.

use std::io::{self, Read as _};
use std::os::fd::AsFd as _;
use std::os::unix::net::UnixStream;
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use agent_talk::{ItemKey, SaidAt, TurnLimit, WhyHeldBack, WriteNote};
use rustix::event::{PollFd, PollFlags, Timespec, poll};

use super::calls::of_the_guard;
use super::keeping::{CallOf, Keeper};
use super::{AFTER_A_FAILURE, Tells, Told, write_by};
use crate::judging::{Goes, MayWrite};

/// A hook gives up on Atlas after five seconds. One that is silent for longer says nothing any more.
const READ_BY: Duration = Duration::from_secs(6);
/// So long a new answer waits at most before its hook is heard.
const LOOKS_EVERY: Timespec = Timespec {
    tv_sec: 0,
    tv_nsec: 20_000_000,
};
/// Atlas had something to say of the call, and nothing told that it arrived: the call may have gone on
/// without it, or was held back by the hook itself.
const MAY_NOT_HAVE_ARRIVED: &str = "answer-may-not-have-arrived";

/// A call that was judged, with what was made of it.
pub(super) struct Answered {
    pub(super) at: SaidAt,
    pub(super) call: String,
    pub(super) is_named: bool,
    pub(super) of: CallOf,
    /// It may have gone on from then on, where the hook did not wait.
    pub(super) since: SystemTime,
    pub(super) limit: TurnLimit,
    pub(super) goes: Goes,
    pub(super) notes: Vec<WriteNote>,
    pub(super) may_write: Option<MayWrite>,
    pub(super) hook: UnixStream,
    pub(super) line: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum IsRead {
    Yes,
    /// It read it and could not say so, or gave up before.
    NotKnown,
}

struct Unread {
    answered: Answered,
    until: Instant,
}

pub(super) struct Answers(Sender<Unread>);

struct Hearing {
    keeper: Option<Keeper>,
    tells: Tells,
}

impl Answers {
    pub(super) fn start(keeper: Option<Keeper>, tells: Tells) -> io::Result<Self> {
        let (given, coming) = channel();
        let hearing = Hearing { keeper, tells };
        thread::Builder::new()
            .name("agent answers".into())
            .spawn(move || hearing.until_told_nothing(&coming))?;
        Ok(Self(given))
    }

    pub(super) fn give(&self, answered: Answered) {
        let until = Instant::now() + READ_BY;
        // Whether it was written tells nothing: a hook that gave up leaves its end open for a moment.
        let _ = write_by(until, &answered.hook, answered.line.as_bytes());
        // Its thread ends only with this.
        let _ = self.0.send(Unread { answered, until });
    }
}

impl Hearing {
    fn until_told_nothing(self, coming: &Receiver<Unread>) {
        let mut unread: Vec<Unread> = Vec::new();
        loop {
            if unread.is_empty() {
                let Ok(next) = coming.recv() else {
                    return;
                };
                unread.push(next);
            }
            loop {
                match coming.try_recv() {
                    Ok(next) => unread.push(next),
                    Err(TryRecvError::Empty) => break,
                    Err(TryRecvError::Disconnected) => return,
                }
            }
            let mut heard = Vec::new();
            unread.retain_mut(|one| match said_back(one) {
                Some(is_read) => {
                    heard.push(self.told_of(&one.answered, is_read));
                    false
                }
                None => true,
            });
            for (at, told) in heard.into_iter().flatten() {
                self.tells.tell(at, told);
            }
            let hooks = unread.iter().map(|one| one.answered.hook.as_fd());
            let mut hooks: Vec<PollFd<'_>> = hooks
                .map(|hook| PollFd::from_borrowed_fd(hook, PollFlags::IN))
                .collect();
            if !hooks.is_empty() && poll(&mut hooks, Some(&LOOKS_EVERY)).is_err() {
                thread::sleep(AFTER_A_FAILURE);
            }
        }
    }

    fn told_of(&self, answered: &Answered, is_read: IsRead) -> Option<(SaidAt, Told)> {
        let mut notes = answered.notes.clone();
        let mut held_back: Option<WhyHeldBack> = None;
        if matches!(answered.goes, Goes::No(_)) {
            self.keeper_hears_of(answered);
        }
        match is_read {
            IsRead::Yes => {
                if let Goes::No(why) = &answered.goes {
                    held_back = Some(why.clone());
                    if let Some(keeper) = &self.keeper {
                        keeper.never_ran(answered.call.clone());
                    }
                }
            }
            IsRead::NotKnown => {
                let had_something_to_say = answered.limit > TurnLimit::Follows
                    || matches!(answered.goes, Goes::OnlyAsked | Goes::No(_));
                if had_something_to_say {
                    notes.push(of_the_guard(MAY_NOT_HAVE_ARRIVED));
                }
            }
        }
        let is_news = held_back.is_some() || !notes.is_empty();
        (is_news && answered.is_named).then(|| {
            let told = Told::Judged {
                call: ItemKey::new(answered.call.clone()),
                held_back,
                notes,
            };
            (answered.at, told)
        })
    }
}

impl Hearing {
    /// Its end would prove that it ran all the same.
    fn keeper_hears_of(&self, held_back: &Answered) {
        let Answered {
            at,
            call,
            of,
            since,
            may_write,
            ..
        } = held_back;
        if let (Some(keeper), Some(writes)) = (&self.keeper, may_write) {
            keeper.may_have_written_since(*at, call.clone(), *of, writes.clone(), *since);
        }
    }
}

/// `None` while it may still say something.
fn said_back(unread: &Unread) -> Option<IsRead> {
    let mut hook = &unread.answered.hook;
    loop {
        match hook.read(&mut [0]) {
            Ok(1) => return Some(IsRead::Yes),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                let is_over = unread.until <= Instant::now();
                return is_over.then_some(IsRead::NotKnown);
            }
            Ok(_) | Err(_) => return Some(IsRead::NotKnown),
        }
    }
}
