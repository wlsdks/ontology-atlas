//! The one way a change is made. An offer reads and names each exact target; a press names the offer
//! and makes its changes. The press is carried to its end whoever stops waiting for it, and whoever
//! presses the same offer again gets its one answer.

use std::io;
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use atlas_contract::{Act, Budget, DoorCode, Halt};
use confined_files::OwnLogRefused;

use crate::act_log::{ActLog, LineFollows, Unended};
use crate::{Claim, EffectOf, Failure, Offered, Performs};
use caught::{Targets, let_go};
use changes::{Ended, OnStep, make_changes};
use desk::{Desk, Found, Offer};

pub(crate) mod caught;
pub(crate) mod changes;
mod desk;
mod offer_id;

#[cfg(test)]
mod tests;

pub use offer_id::OfferId;

struct Shared {
    /// `None` where nobody gave a place for the log: every press is then refused.
    log_folder: Option<PathBuf>,
    /// Taken at the first need and held until Atlas quits.
    log: Mutex<Option<ActLog>>,
    desk: Mutex<Desk>,
    a_press_ended: Condvar,
}

#[derive(Clone)]
pub struct Door(Arc<Shared>);

/// Whether the presses under way ended in time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[must_use]
pub enum Drained {
    All,
    SomeStillRun,
}

/// Ends its press when it is dropped, a panic included: whoever waits gets the answer, and its claims
/// are free.
struct Turn<'door> {
    door: &'door Door,
    id: OfferId,
    answer: Result<Arc<[Ended]>, DoorCode>,
}

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        let mut desk = self.door.desk();
        desk.end(self.id, self.answer.clone(), Instant::now());
        drop(desk);
        self.door.0.a_press_ended.notify_all();
    }
}

fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Default for Door {
    fn default() -> Self {
        Self::of(None)
    }
}

impl Door {
    pub fn with_log_in(folder: PathBuf) -> Self {
        Self::of(Some(folder))
    }

    fn of(log_folder: Option<PathBuf>) -> Self {
        Self(Arc::new(Shared {
            log_folder,
            log: Mutex::default(),
            desk: Mutex::default(),
            a_press_ended: Condvar::new(),
        }))
    }

    /// The changes an earlier Atlas left without an ending: it has no record of how they ended. An act
    /// that `REMOVES_REMADE` output may also have made one that has no line at all.
    ///
    /// It takes the log, so Atlas asks at its start: a press on a disk that filled up since finds it open.
    pub fn unended(&self) -> Result<Vec<Unended>, Failure> {
        Ok(self.with_log(|log| Ok(log.unended().to_vec()))?)
    }

    /// From here on no change is begun. The one in hand goes on: [`Door::drain`] waits for it.
    pub fn close(&self) {
        self.desk().close();
    }

    pub fn drain(&self, until: Instant) -> Drained {
        let mut desk = self.desk();
        while desk.is_any_press_running() {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Drained::SomeStillRun;
            }
            let woken = self.0.a_press_ended.wait_timeout(desk, left);
            desk = woken.unwrap_or_else(PoisonError::into_inner).0;
        }
        Drained::All
    }

    /// Reads and names the targets; changes nothing.
    pub(crate) fn offer<A: Act, P: Performs<A>>(
        &self,
        performer: &Arc<P>,
        input: A::Input,
        budget: &Budget,
    ) -> Result<(OfferId, A::Shown), Halt<A::Failure>> {
        let Offered { shown, targets } = performer.offer(input, budget)?;
        let targets = Targets(targets);
        let mut claims = P::claims(&targets.0);
        if claims.is_empty() {
            claims.push(Claim::act::<A>());
        }
        let id = OfferId::new();
        let performer = Arc::clone(performer);
        let offer = Offer {
            act: A::NAME,
            claims,
            made_at: Instant::now(),
            run: Box::new(move |door, on_step| {
                make_changes::<A, P>(door, &performer, id, &targets.0, on_step)
            }),
        };
        self.forget_the_old(offer.made_at);
        self.desk().put(id, offer);
        Ok((id, shown))
    }

    /// Makes the changes offered, or waits for whoever does. It blocks for as long as they take, and
    /// only its first caller hears each step.
    pub(crate) fn press_of<A: Act, P: Performs<A>>(
        &self,
        id: OfferId,
        on_step: &OnStep,
    ) -> Result<Arc<[Ended]>, Failure> {
        // First, so that a press which cannot be recorded leaves its offer standing. A press under way
        // is still joined: the log it took is never given back.
        if let Err(no_record) = self.with_log(|_| Ok(()))
            && no_record.allows::<A, P>().is_none()
        {
            return Err(no_record.into());
        }
        self.press(A::NAME, id, on_step)
    }

    fn press(
        &self,
        act: &'static str,
        id: OfferId,
        on_step: &OnStep,
    ) -> Result<Arc<[Ended]>, Failure> {
        let now = Instant::now();
        self.forget_the_old(now);
        let found = self.desk().begin(act, id, now)?;
        let answer = match found {
            Found::Begun(answer) => answer,
            Found::Begins(run, answer) => {
                let mut turn = Turn {
                    door: self,
                    id,
                    answer: Err(DoorCode::AtlasDefect),
                };
                turn.answer = Ok(run(self, on_step));
                let_go(run);
                drop(turn);
                answer
            }
        };
        Ok(answer.wait().clone()?)
    }

    fn forget_the_old(&self, now: Instant) {
        let forgotten = self.desk().forget_the_old(now);
        forgotten.into_iter().for_each(let_go);
    }

    /// Why no change may begin now, if none may.
    fn closing(&self) -> Option<DoorCode> {
        self.desk().closing()
    }

    /// A copy of Atlas that could not take the log asks for it again at its next press.
    fn with_log<T>(&self, work: impl FnOnce(&mut ActLog) -> io::Result<T>) -> Result<T, NoRecord> {
        let mut log = held(&self.0.log);
        let taken = match &mut *log {
            Some(taken) => taken,
            untaken => {
                let folder = self.0.log_folder.as_ref();
                let folder = folder.ok_or(NoRecord {
                    code: DoorCode::CannotRecord,
                    cause: None,
                })?;
                untaken.insert(ActLog::take(folder)?)
            }
        };
        work(taken).map_err(|error| NoRecord {
            code: DoorCode::CannotRecord,
            cause: Some(error),
        })
    }

    fn desk(&self) -> MutexGuard<'_, Desk> {
        held(&self.0.desk)
    }
}

/// The act log is out of reach, and what the disk answered.
struct NoRecord {
    code: DoorCode,
    cause: Option<io::Error>,
}

impl NoRecord {
    /// What may still make a change of this act: only what it declared, and only for want of space.
    fn allows<A: Act, P: Performs<A>>(&self) -> Option<(EffectOf<A, P, LineFollows>, LineFollows)> {
        P::REMOVES_REMADE.zip(self.for_want_of_space())
    }

    /// Never of a log that cannot be locked: that one may be another Atlas's, whatever the disk says.
    fn for_want_of_space(&self) -> Option<LineFollows> {
        let refused = self.cause.as_ref()?;
        (self.code == DoorCode::CannotRecord)
            .then(|| LineFollows::for_want_of_space(refused))
            .flatten()
    }
}

impl From<OwnLogRefused> for NoRecord {
    fn from(refused: OwnLogRefused) -> Self {
        let (code, cause) = match refused {
            OwnLogRefused::HeldByAnother => (DoorCode::AnotherAtlas, None),
            OwnLogRefused::NoLock(error) => (DoorCode::CannotLockRecord, Some(error)),
            OwnLogRefused::Unusable(error) => (DoorCode::CannotRecord, Some(error)),
        };
        Self { code, cause }
    }
}

impl From<NoRecord> for Failure {
    fn from(NoRecord { code, cause }: NoRecord) -> Self {
        Self::Door { code, cause }
    }
}
