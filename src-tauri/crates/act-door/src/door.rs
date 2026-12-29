//! The one way a change is made. An offer reads and names each exact target; a press names the offer
//! and makes its changes. The press is carried to its end whoever stops waiting for it, and whoever
//! presses the same offer again gets its one answer.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use atlas_contract::{Act, Budget, DoorCode, Halt};
use confined_files::OwnLogRefused;

use crate::act_log::{ActLog, BegunBy, LineFollows, Made, Receipt, Unended, made_in};
use crate::{Claim, Drained, EffectOf, Failure, Offered, Performs, Turn, Turns};
use caught::{Targets, caught, let_go};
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
    /// `None` where nobody gave a place for the log: only an act that `NEEDS_NO_LOG` is then made.
    log_folder: Option<PathBuf>,
    /// Taken at the first need and held until Atlas quits.
    log: Mutex<Option<ActLog>>,
    desk: Mutex<Desk>,
    turns: Turns,
}

#[derive(Clone)]
pub struct Door(Arc<Shared>);

/// Ends its press when it is dropped, a panic included: whoever waits gets the answer, and then its
/// claims are free.
struct Pressing<'door> {
    door: &'door Door,
    id: OfferId,
    answer: Result<Arc<[Ended]>, DoorCode>,
    /// Dropped last, once the answer is there.
    turn: Turn,
}

impl Drop for Pressing<'_> {
    fn drop(&mut self) {
        let answer = self.answer.clone();
        self.door.desk().end(self.id, answer, Instant::now());
    }
}

fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

fn claims_of<A: Act, P: Performs<A>>(targets: &[(P::Target, P::Seen)]) -> Arc<[Claim]> {
    let mut claims = P::claims(targets);
    if claims.is_empty() {
        claims.push(Claim::act::<A>());
    }
    claims.into()
}

impl Default for Door {
    fn default() -> Self {
        Self::without_a_log(Turns::shared_with_nobody())
    }
}

impl Door {
    /// Its presses and whoever takes a turn of `turns` wait for each other.
    pub fn with_log_in(folder: PathBuf, turns: Turns) -> Self {
        Self::of(Some(folder), turns)
    }

    /// Every press is refused but that of an act which `NEEDS_NO_LOG`.
    pub fn without_a_log(turns: Turns) -> Self {
        Self::of(None, turns)
    }

    fn of(log_folder: Option<PathBuf>, turns: Turns) -> Self {
        Self(Arc::new(Shared {
            log_folder,
            log: Mutex::default(),
            desk: Mutex::default(),
            turns,
        }))
    }

    /// The changes an earlier Atlas left without an ending: it has no record of how they ended. An act
    /// that `REMOVES_REMADE` output, `ONLY_TAKES_AWAY` or `NEEDS_NO_LOG` may also have made one that has no
    /// line at all.
    ///
    /// It takes the log, so Atlas asks at its start: a press on a disk that filled up since finds it open.
    pub fn unended(&self) -> Result<Vec<Unended>, Failure> {
        Ok(self.with_log(|log| Ok(log.unended().to_vec()))?)
    }

    /// A person has seen the line [`Door::unended`] names so: it is named no more, by no later start either.
    pub fn seen(&self, id: &str, n: u64) -> Result<(), Failure> {
        Ok(self.with_log(|log| log.seen(id, n))?)
    }

    /// The changes that the act `A` made in the repository of `folder`, by the lines the log holds now, the
    /// newest first and `most` of them. It reads the whole log.
    pub fn made<A: Act>(&self, folder: &Path, most: usize) -> Result<Vec<Made>, Failure> {
        let held = self.with_log(ActLog::held)?;
        Ok(made_in(&held, A::NAME, folder, most))
    }

    /// A turn beside the presses, for work nobody pressed: `act-busy` at once where somebody holds or
    /// awaits any of `claims`. It is given back as soon as it [`Turn::is_awaited`].
    pub fn turn_now(&self, claims: Vec<Claim>) -> Result<Turn, DoorCode> {
        self.0.turns.now(claims)
    }

    /// From here on no change is begun, and no turn is given. What is in hand goes on: [`Door::drain`]
    /// waits for it.
    pub fn close(&self) {
        self.0.turns.close();
    }

    /// Waits for the presses under way and for whoever else holds a turn.
    pub fn drain(&self, until: Instant) -> Drained {
        self.0.turns.drain(until)
    }

    /// Reads and names the targets; changes nothing.
    pub(crate) fn offer<A: Act, P: Performs<A>>(
        &self,
        performer: &Arc<P>,
        input: A::Input,
        budget: &Budget,
    ) -> Result<(OfferId, A::Shown), Halt<A::Failure>> {
        self.offer_by::<A, P>(BegunBy::Person, performer, input, budget)
    }

    /// Carries out the act `A` for a rule the person set, with nobody there to press: its offer, and at
    /// once its changes, each with its line, which says that a rule began it.
    ///
    /// Only an act that `REMOVES_REMADE` output or `ONLY_MOVES_A_BRANCH_FORWARD` compiles here. Every other
    /// one waits for a person.
    pub fn by_rule<A: Act, P: Performs<A>>(
        &self,
        performer: &Arc<P>,
        input: A::Input,
        budget: &Budget,
        on_step: &OnStep,
    ) -> Result<(), RuleHalt<A::Failure>> {
        const {
            assert!(
                P::REMOVES_REMADE.is_some() != P::ONLY_MOVES_A_BRANCH_FORWARD,
                "a rule may only begin an act that removes output which is made again, or one that only \
                 moves a branch forward to a commit its remote has"
            );
            assert!(
                !P::ONLY_MOVES_A_BRANCH_FORWARD
                    || (P::ONLY_TAKES_AWAY.is_none() && P::NEEDS_NO_LOG.is_none()),
                "a branch is moved by a rule only once its line is on the disk"
            );
        }
        let (id, _) = self
            .offer_by::<A, P>(BegunBy::Rule, performer, input, budget)
            .map_err(RuleHalt::NotOffered)?;
        let ends = self.press_of::<A, P>(id, on_step);
        ends.map(drop).map_err(RuleHalt::Refused)
    }

    /// Carries out the act `A` for the person who presses it in a window that Atlas draws itself, where no page
    /// asks for the offer first: its offer, and at once its changes, each with its line. It blocks for as long
    /// as they take. Whoever calls it says that the person pressed.
    pub fn by_person<A: Act, P: Performs<A>>(
        &self,
        performer: &Arc<P>,
        input: A::Input,
        budget: &Budget,
    ) -> Result<(), RuleHalt<A::Failure>> {
        let offered = self.offer::<A, P>(performer, input, budget);
        let (id, _) = offered.map_err(RuleHalt::NotOffered)?;
        let ends = self.press_of::<A, P>(id, &(Box::new(|_| {}) as OnStep));
        ends.map(drop).map_err(RuleHalt::Refused)
    }

    fn offer_by<A: Act, P: Performs<A>>(
        &self,
        by: BegunBy,
        performer: &Arc<P>,
        input: A::Input,
        budget: &Budget,
    ) -> Result<(OfferId, A::Shown), Halt<A::Failure>> {
        let Offered { shown, targets } = performer.offer(input, budget)?;
        let targets = Targets(targets);
        let id = OfferId::new();
        let performer = Arc::clone(performer);
        let offer = Offer {
            act: A::NAME,
            claims: claims_of::<A, P>(&targets.0),
            made_at: Instant::now(),
            stops_first: P::NEEDS_NO_LOG
                .and(P::STOPS_FIRST)
                .zip(targets.0.first())
                .map(|(stops, (target, _))| stops(&performer, target)),
            run: Box::new(move |door, turn, on_step| {
                make_changes::<A, P>(door, turn, &performer, (id, by), &targets.0, on_step)
            }),
        };
        self.forget_the_old(offer.made_at);
        self.desk().put(id, offer);
        Ok((id, shown))
    }

    /// Makes the changes offered once its turn comes, or waits for whoever does. It blocks for as long
    /// as they take, and only its first caller hears each step.
    pub(crate) fn press_of<A: Act, P: Performs<A>>(
        &self,
        id: OfferId,
        on_step: &OnStep,
    ) -> Result<Arc<[Ended]>, Failure> {
        let stops = match self.closing() {
            None => self.desk().take_stop(A::NAME, id, Instant::now()),
            Some(_) => None,
        };
        if let Some(stops) = stops {
            caught(stops);
        }
        // Next, so that a press which cannot be recorded leaves its offer standing. A press under way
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
        let pressed_at = Instant::now();
        self.forget_the_old(pressed_at);
        // Not under the desk's lock, which nobody holds while a disk is asked.
        let found = self.desk().take(act, id, pressed_at);
        let found = match found {
            Err(DoorCode::OfferExpired) => return Err(self.receipt_of(act, id)?.into()),
            found => found?,
        };
        let answer = match found {
            Found::Begun(answer) => answer,
            Found::Begins { offer, answer } => {
                // Nobody forgets an offer that is in hand here, however long this takes.
                match self.0.turns.wait(Arc::clone(&offer.claims)) {
                    Ok(turn) => self.run(id, offer, turn, on_step),
                    Err(refused) => self.desk().put_back(id, offer, refused),
                }
                answer
            }
        };
        Ok(answer.wait().clone()?)
    }

    /// What is known of a request that is on the desk no more.
    fn receipt_of(&self, act: &str, id: OfferId) -> Result<DoorCode, Failure> {
        let receipt = self.with_log(|log| Ok(log.receipt(act, id)))?;
        Ok(match receipt {
            Some(Receipt::Ended) => DoorCode::ActOnRecord,
            Some(Receipt::CannotTell) => DoorCode::ActCutOff,
            None => DoorCode::OfferExpired,
        })
    }

    fn run(&self, id: OfferId, offer: Offer, turn: Turn, on_step: &OnStep) {
        let mut pressing = Pressing {
            door: self,
            id,
            answer: Err(DoorCode::AtlasDefect),
            turn,
        };
        pressing.answer = Ok((offer.run)(self, &pressing.turn, on_step));
        let_go(offer);
    }

    fn forget_the_old(&self, now: Instant) {
        let forgotten = self.desk().forget_the_old(now);
        forgotten.into_iter().for_each(let_go);
    }

    /// Why no change may begin now, if none may.
    fn closing(&self) -> Option<DoorCode> {
        self.0.turns.is_closed().then_some(DoorCode::AppClosing)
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

/// Why a rule changed nothing.
#[derive(Debug)]
pub enum RuleHalt<Refusal> {
    /// There was nothing to do, or it could not be read in time.
    NotOffered(Halt<Refusal>),
    /// The door let none begin.
    Refused(Failure),
}

/// The act log is out of reach, and what the disk answered.
struct NoRecord {
    code: DoorCode,
    cause: Option<io::Error>,
}

impl NoRecord {
    /// What may still make a change of this act: only what it declared, and but for one that `NEEDS_NO_LOG`
    /// only for want of space.
    fn allows<A: Act, P: Performs<A>>(&self) -> Option<(EffectOf<A, P, LineFollows>, LineFollows)> {
        if let Some(effect) = P::NEEDS_NO_LOG {
            return Some((effect, LineFollows::for_any_reason()));
        }
        P::REMOVES_REMADE
            .or(P::ONLY_TAKES_AWAY)
            .zip(self.for_want_of_space())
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
