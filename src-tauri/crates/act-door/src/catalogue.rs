use std::collections::HashMap;
use std::fmt;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::pin::Pin;
use std::sync::Arc;

use actor_kit::{AtOnce, Slots, Stopped};
use atlas_contract::{Answers, Budget, Cue, Fetch, Fetches, Gives, Halt, Query};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::caller::CallerKind;
use crate::{Caller, Defect, Door, Failure};
use acts::PendingPress;
use streams::StreamAsk;

pub(crate) mod acts;
pub(crate) mod streams;
#[cfg(test)]
mod tests;

/// How many reads of one fetch run at once: two for each subject, so one that hangs costs the other
/// subjects nothing, until four names hang. A subject is the text as asked, so one repository can
/// have several. The second read of a subject helps only a reader
/// with no lock of its own: while one of theirs hangs, activity, load and sessions answer `null`,
/// and the field and the file pulse wait, for every repository.
const FETCHES_AT_ONCE: AtOnce = AtOnce {
    each_subject: 2,
    altogether: 8,
};

type Ask = Box<dyn Fn(&Value) -> Result<Dispatched, Failure> + Send + Sync>;

/// Every operation this program answers, by the name its callers use.
pub struct Catalogue {
    operations: HashMap<&'static str, Ask>,
}

impl fmt::Debug for Catalogue {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.debug_set().entries(self.names()).finish()
    }
}

/// An operation's answer, written as the JSON text a caller receives.
#[derive(Debug)]
pub struct AnswerJson(String);

impl AnswerJson {
    pub fn into_string(self) -> String {
        self.0
    }

    fn of(output: &impl Serialize) -> Result<Self, Failure> {
        serde_json::to_string(output)
            .map(Self)
            .map_err(|error| Defect::UnwritableAnswer(error).into())
    }
}

/// What a dispatch hands back. The kind of operation decides, so no operation picks its thread.
#[derive(Debug)]
pub enum Dispatched {
    Answered(AnswerJson),
    Pending(PendingFetch),
    Acting(PendingPress),
    Streaming(StreamAsk),
}

/// A fetch, or the offer of an act, whose input is decoded and whose read has not begun.
pub struct PendingFetch(Pin<Box<dyn Future<Output = Result<AnswerJson, Failure>> + Send>>);

impl PendingFetch {
    /// Answers at the fetch's deadline at the latest, whatever became of the read. The deadline
    /// counts from here.
    pub async fn run(self) -> Result<AnswerJson, Failure> {
        self.0.await
    }
}

impl fmt::Debug for PendingFetch {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("PendingFetch")
    }
}

impl Catalogue {
    /// In no order.
    pub fn names(&self) -> impl Iterator<Item = &'static str> {
        self.operations.keys().copied()
    }

    pub fn dispatch(
        &self,
        caller: &Caller,
        name: &str,
        input: &Value,
    ) -> Result<Dispatched, Failure> {
        // The person may ask everything. A second caller kind stops this line compiling, so what
        // it may read, and whether it may give a cue, is decided here before it can ask.
        let CallerKind::Person = caller.kind;
        let ask = self.operations.get(name).ok_or(Failure::UnknownOperation)?;
        ask(input)
    }
}

/// Why no catalogue was made of the operations added.
#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum CatalogueFault {
    #[error("two operations are named {name}")]
    NamedTwice { name: &'static str },
    #[error(
        "`Target` and `Seen` of {name} are one type, so its `look` could hand back what it was given: \
         give what it reads a type of its own"
    )]
    LookMayReadNothing { name: &'static str },
}

#[derive(Default)]
pub struct CatalogueBuilder {
    operations: HashMap<&'static str, Ask>,
    fault: Option<CatalogueFault>,
    door: Door,
}

impl CatalogueBuilder {
    pub fn query<Q: Query>(&mut self, present: impl Answers<Q> + Send + Sync + 'static) {
        self.add(
            Q::NAME,
            Box::new(move |input| {
                let input = decode::<Q::Input>(input)?;
                caught(|| match present.answer(input) {
                    Ok(output) => AnswerJson::of(&output).map(Dispatched::Answered),
                    Err(failure) => Err(Failure::refused(&failure)),
                })
            }),
        );
    }

    pub fn cue<C: Cue>(&mut self, giver: impl Gives<C> + Send + Sync + 'static) {
        self.add(
            C::NAME,
            Box::new(move |input| {
                let input = decode::<C::Input>(input)?;
                caught(|| match giver.give(input) {
                    Ok(()) => AnswerJson::of(&()).map(Dispatched::Answered),
                    Err(failure) => Err(Failure::refused(&failure)),
                })
            }),
        );
    }

    pub fn fetch<F: Fetch>(&mut self, reader: impl Fetches<F> + Send + Sync + 'static) {
        let reader = Arc::new(reader);
        let slots = Slots::new(FETCHES_AT_ONCE);
        self.add(
            F::NAME,
            Box::new(move |input| {
                let input = decode::<F::Input>(input)?;
                let subject = caught(|| Ok(F::subject(&input)))?;
                let (reader, slots) = (Arc::clone(&reader), slots.clone());
                Ok(Dispatched::Pending(PendingFetch(Box::pin(async move {
                    let budget = Budget::of(F::DEADLINE);
                    let read = move || fetched::<F>(&*reader, input, &budget);
                    match slots.run(subject, F::DEADLINE, read).await {
                        Ok(answer) => answer,
                        Err(Stopped::DeadlinePassed) => Err(late::<F>()),
                        Err(Stopped::Panicked) => Err(Defect::Panicked.into()),
                    }
                }))))
            }),
        );
    }

    pub fn build(self) -> Result<Catalogue, CatalogueFault> {
        match self.fault {
            Some(fault) => Err(fault),
            None => Ok(Catalogue {
                operations: self.operations,
            }),
        }
    }

    fn add(&mut self, name: &'static str, ask: Ask) {
        if self.operations.insert(name, ask).is_some() {
            self.fault = Some(CatalogueFault::NamedTwice { name });
        }
    }
}

/// serde also reads a record from an array of its fields in order, which no page sends. Should a
/// second kind of caller arrive, a top-level array is refused here, for every door.
fn decode<Input: DeserializeOwned>(input: &Value) -> Result<Input, Failure> {
    caught(|| Input::deserialize(input).map_err(Failure::InvalidInput))
}

fn late<F: Fetch>() -> Failure {
    Failure::DeadlinePassed {
        ask_again: F::ASK_AGAIN,
    }
}

fn fetched<F: Fetch>(
    reader: &impl Fetches<F>,
    input: F::Input,
    budget: &Budget,
) -> Result<AnswerJson, Failure> {
    // The pool may start it only after its caller was told.
    if budget.left().is_err() {
        return Err(late::<F>());
    }
    match reader.fetch(input, budget) {
        Ok(output) => AnswerJson::of(&output),
        Err(Halt::Late) => Err(late::<F>()),
        Err(Halt::Refused(failure)) => Err(Failure::refused(&failure)),
    }
}

/// A panic in an operation's own code ends here as this one call's failure: a query is answered, and
/// every input decoded, on the app's main thread, where it would take the app down.
fn caught<Done>(work: impl FnOnce() -> Result<Done, Failure>) -> Result<Done, Failure> {
    catch_unwind(AssertUnwindSafe(work)).unwrap_or(Err(Failure::Defect(Defect::Panicked)))
}
