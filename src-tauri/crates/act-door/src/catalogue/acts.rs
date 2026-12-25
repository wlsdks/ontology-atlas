use std::any::TypeId;
use std::fmt;
use std::sync::Arc;
use std::time::Duration;

use actor_kit::{Slots, Stopped};
use atlas_contract::{Act, Budget, DoorCode, Halt, Text};
use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use tokio::task::spawn_blocking;

use super::{
    AnswerJson, CatalogueBuilder, CatalogueFault, Dispatched, FETCHES_AT_ONCE, PendingFetch, decode,
};
use crate::door::caught::let_go;
use crate::door::changes::{Ended, OnStep};
use crate::{Defect, Door, Failure, OfferId, Performs};

/// The pause a caller whose offer came late is told to make.
const OFFER_AGAIN: Duration = Duration::from_mins(1);

/// A press that has not begun: its transport says first where each step goes.
pub struct PendingPress {
    request: OfferId,
    begin: Box<dyn FnOnce(OnStep) -> PendingFetch + Send>,
}

impl PendingPress {
    /// The request it is a part of, which its line in the act log names too.
    pub fn request(&self) -> OfferId {
        self.request
    }

    pub fn telling(self, on_step: OnStep) -> PendingFetch {
        (self.begin)(on_step)
    }
}

impl fmt::Debug for PendingPress {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("PendingPress")
    }
}

/// What a caller sends under the name of an act.
#[derive(Deserialize)]
#[serde(tag = "ask", rename_all = "kebab-case", deny_unknown_fields)]
enum Asked<Input> {
    Offer {
        input: Input,
    },
    Press {
        id: Text<36>,
        /// The transport reads it before the door does.
        #[serde(default, rename = "steps")]
        _steps: IgnoredAny,
    },
}

#[derive(Serialize)]
struct OfferTold<Shown> {
    act: &'static str,
    id: OfferId,
    shown: Shown,
}

impl CatalogueBuilder {
    /// The acts of a builder made without a door are offered and never carried out.
    pub fn with_door(door: Door) -> Self {
        Self {
            door,
            ..Self::default()
        }
    }

    pub fn act<A: Act>(&mut self, performer: impl Performs<A>) {
        self.performed_by::<A, _>(performer);
    }

    fn performed_by<A: Act, P: Performs<A>>(&mut self, performer: P) {
        const {
            assert!(
                size_of::<P::Seen>() > 0,
                "`Seen` holds nothing, so the second read could never differ from the first"
            );
        }
        if TypeId::of::<P::Target>() == TypeId::of::<P::Seen>() {
            self.fault = Some(CatalogueFault::LookMayReadNothing { name: A::NAME });
        }
        let (performer, door) = (Arc::new(performer), self.door.clone());
        let slots = Slots::<()>::new(FETCHES_AT_ONCE);
        self.add(
            A::NAME,
            Box::new(move |asked| {
                let door = door.clone();
                Ok(match decode::<Asked<A::Input>>(asked)? {
                    Asked::Offer { input } => {
                        let (performer, slots) = (Arc::clone(&performer), slots.clone());
                        Dispatched::Pending(PendingFetch(Box::pin(async move {
                            let budget = Budget::of(A::DEADLINE);
                            let read = move || offered::<A, P>(&door, &performer, input, &budget);
                            match slots.run(None, A::DEADLINE, read).await {
                                Ok(answer) => answer,
                                Err(Stopped::DeadlinePassed) => Err(late()),
                                Err(Stopped::Panicked) => Err(Defect::Panicked.into()),
                            }
                        })))
                    }
                    Asked::Press { id, .. } => {
                        let id = OfferId::parse(id.as_str()).ok_or(DoorCode::OfferExpired)?;
                        Dispatched::Acting(PendingPress {
                            request: id,
                            begin: Box::new(move |on_step| {
                                PendingFetch(Box::pin(pressed(
                                    door,
                                    Door::press_of::<A, P>,
                                    id,
                                    on_step,
                                )))
                            }),
                        })
                    }
                })
            }),
        );
    }
}

const fn late() -> Failure {
    Failure::DeadlinePassed {
        ask_again: OFFER_AGAIN,
    }
}

fn offered<A: Act, P: Performs<A>>(
    door: &Door,
    performer: &Arc<P>,
    input: A::Input,
    budget: &Budget,
) -> Result<AnswerJson, Failure> {
    // The pool may start it only after its caller was told.
    if budget.left().is_err() {
        return Err(late());
    }
    match door.offer::<A, P>(performer, input, budget) {
        Ok((id, shown)) => AnswerJson::of(&OfferTold {
            act: A::NAME,
            id,
            shown,
        }),
        Err(Halt::Refused(failure)) => Err(Failure::refused(&failure)),
        Err(Halt::Late) => Err(late()),
    }
}

/// `Door::press_of` of one act.
type PressOf = fn(&Door, OfferId, &OnStep) -> Result<Arc<[Ended]>, Failure>;

/// On a thread that goes on when this is dropped.
async fn pressed(
    door: Door,
    press_of: PressOf,
    id: OfferId,
    on_step: OnStep,
) -> Result<AnswerJson, Failure> {
    let press = spawn_blocking(move || {
        let answer = press_of(&door, id, &on_step);
        let_go(on_step);
        answer
    });
    match press.await {
        Ok(Ok(all)) => AnswerJson::of(&all.as_ref()),
        Ok(Err(failure)) => Err(failure),
        Err(_) => Err(Defect::Panicked.into()),
    }
}
