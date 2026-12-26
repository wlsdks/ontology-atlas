//! One task for each conversation: it alone holds the conversation's state and the mandate of its open
//! turn, takes everything that happens one at a time, and has its [`Host`] do what follows. It waits
//! for nothing but its mailbox, so a stop or a switch to asking is taken at the next step however much
//! the program still says.

mod asked_call;
mod command;
mod delivery;
mod host;
mod open_turn;
mod run;
mod write_groups;

#[cfg(test)]
mod tests;

use actor_kit::{Address, Mailbox};
use tokio::runtime::Handle;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::JoinHandle;
use turn_judge::Asking;

pub use command::{FromProgram, PersonAnswer, Rest};
pub use delivery::{Delivery, Taken};
pub use host::{
    AllowTaken, CallMay, HeldIn, Host, JudgedAnswer, Judging, Says, TurnTerms, UndoStep, UndoTaken,
    WhatTurnDid,
};

use crate::conversation::{
    AlreadyRuns, Answered, Beginning, Conversation, NextProgram, NotChosen, NotSent, Request,
    TurnId,
};
use crate::limits::WAITING_COMMANDS;
use agent_programs::Adapter;
use agent_protocol::{ModeId, ModelId};
use command::{Command, LastTurn, Pressing};
use run::Actor;

/// The conversation is no longer held: it was closed, or its task failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Gone;

/// How others reach one conversation. It ends once no copy of this is left.
#[derive(Debug, Clone)]
pub struct ConversationHandle {
    pressing: watch::Sender<Pressing>,
    last_turn: LastTurn,
    commands: mpsc::Sender<Command>,
}

/// Where the holder of one program puts what it says. A program that talks faster than its
/// conversation listens waits at its own pipe. Each program has its own, and once the next is opened
/// nothing of this one is heard. Dropped without a word of its end, the program counts as ended.
#[derive(Debug)]
pub struct ProgramLines(mpsc::Sender<FromProgram>);

/// A conversation that just began to be held.
#[derive(Debug)]
pub struct Held {
    pub handle: ConversationHandle,
    /// Ends with the conversation, and with an error where its task failed: it is not started again.
    pub ends: JoinHandle<()>,
}

pub fn hold(
    on: &Handle,
    held_in: HeldIn,
    adapter: Adapter,
    asking: Asking,
    host: impl Host,
) -> Held {
    let (address, mailbox) = Mailbox::new(Pressing::new(asking), WAITING_COMMANDS);
    let Address { cell, commands } = address;
    let to_itself = commands.downgrade();
    let last_turn = LastTurn::default();
    let actor = Actor::new(
        held_in,
        Conversation::new(adapter),
        host,
        to_itself,
        mailbox,
        last_turn.clone(),
    );
    Held {
        handle: ConversationHandle {
            pressing: cell,
            last_turn,
            commands,
        },
        ends: on.spawn(actor.run()),
    }
}

impl ProgramLines {
    pub async fn tell(&self, said: FromProgram) -> Result<(), Gone> {
        self.0.send(said).await.map_err(|_| Gone)
    }
}

impl ConversationHandle {
    /// Stops this turn and no later one: a late word on an earlier turn takes back no stop, and one on a
    /// turn there never was counts for nothing. It is taken before anything that waits, and nobody has to
    /// wait for it.
    pub fn stop(&self, turn: TurnId) {
        if self.last_turn.has_opened(turn) {
            self.pressing
                .send_modify(|pressing| pressing.stop = pressing.stop.max(Some(turn)));
        }
    }

    /// The person's setting, which counts from the next answer to the program on. Switched on, it
    /// narrows the open turn; switched off, it is for the next one.
    pub fn ask(&self, asking: Asking) {
        self.pressing
            .send_modify(|pressing| pressing.asking = asking);
    }

    /// A program was started and is to be spoken to; what it says goes to the lines this answers. Whether
    /// every write asks is the setting's. It may come as soon as the end of the program before it was told.
    pub async fn open(
        &self,
        beginning: Beginning,
    ) -> Result<Result<ProgramLines, AlreadyRuns>, Gone> {
        self.tell(|told| Command::Open(Box::new(beginning), told))
            .await
    }

    pub async fn prompt(
        &self,
        request: Request,
        terms: TurnTerms,
    ) -> Result<Taken<Result<TurnId, NotSent>>, Gone> {
        self.tell(|told| Command::Prompt(request, Box::new(terms), told))
            .await
    }

    /// The person's answer to a card. Whoever brings one that allows a write has the undo store set the
    /// changes of others apart first, for from here on a change may be the program's.
    pub async fn answer(&self, answer: PersonAnswer) -> Result<Taken<Answered>, Gone> {
        self.tell(|told| Command::Answer(answer, told)).await
    }

    /// Sends the answer the judge allowed, once every line before it has reached the program and if it
    /// still holds then: the person may have switched to asking, or stopped the turn, since it was
    /// judged. The changes of others are set apart before it, as for [`Self::answer`].
    pub async fn allow(&self, judged: JudgedAnswer) -> Result<Taken<AllowTaken>, Gone> {
        self.tell(|told| Command::Allow(Box::new(judged), told))
            .await
    }

    pub async fn choose_model(&self, model: ModelId) -> Result<Taken<Result<(), NotChosen>>, Gone> {
        self.tell(|told| Command::ChooseModel(model, told)).await
    }

    pub async fn choose_mode(&self, mode: ModeId) -> Result<Taken<Result<(), NotChosen>>, Gone> {
        self.tell(|told| Command::ChooseMode(mode, told)).await
    }

    /// The program keeps an allow in a file and was not told to ask about it: it ends, as where every write
    /// is to ask and it was given one in this conversation.
    pub async fn end_for_kept_allow(&self, next: NextProgram) -> Result<(), Gone> {
        self.tell(|told| Command::EndForKeptAllow(next, told)).await
    }

    async fn tell<T>(
        &self,
        command: impl FnOnce(oneshot::Sender<T>) -> Command,
    ) -> Result<T, Gone> {
        let (told, answer) = oneshot::channel();
        let sent = self.commands.send(command(told)).await;
        sent.map_err(|_| Gone)?;
        answer.await.map_err(|_| Gone)
    }
}
