//! One task for each conversation: it alone holds the conversation's state and the mandate of its open
//! turn, takes everything that happens one at a time, and has its [`Host`] do what follows. It waits
//! for nothing but its mailbox, so a stop or a switch to asking is taken at the next step however much
//! the program still says.

mod asked_call;
mod command;
mod host;
mod open_turn;
mod run;
mod write_groups;

#[cfg(test)]
mod tests;

use actor_kit::{Address, Mailbox, Waiting};
use tokio::runtime::Handle;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::JoinHandle;
use turn_judge::Asking;

pub use command::{FromProgram, PersonAnswer, Rest};
pub use host::{
    AllowTaken, CallMay, HeldIn, Host, JudgedAnswer, Judging, Says, TurnTerms, UndoStep, UndoTaken,
    WhatTurnDid,
};

use crate::conversation::{
    AlreadyRuns, Answered, Beginning, Conversation, NotChosen, NotSent, Request, TurnId,
};
use crate::limits::{WAITING_COMMANDS, WAITING_LINES};
use agent_programs::Adapter;
use agent_protocol::{ModeId, ModelId};
use command::{Command, Pressing};
use run::Actor;

/// The conversation is no longer held: it was closed, or its task failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Gone;

/// How others reach one conversation. It ends once no copy of this is left.
#[derive(Debug, Clone)]
pub struct ConversationHandle {
    pressing: watch::Sender<Pressing>,
    commands: mpsc::Sender<Command>,
}

/// Where the holder of the program puts what it says. A program that talks faster than its
/// conversation listens waits at its own pipe.
#[derive(Debug, Clone)]
pub struct ProgramLines(mpsc::Sender<FromProgram>);

/// A conversation that just began to be held.
#[derive(Debug)]
pub struct Held {
    pub handle: ConversationHandle,
    pub lines: ProgramLines,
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
    let waiting = Waiting {
        commands: WAITING_COMMANDS,
        lines: WAITING_LINES,
    };
    let (address, mailbox) = Mailbox::new(Pressing::new(asking), waiting);
    let Address {
        cell,
        commands,
        lines,
    } = address;
    let to_itself = commands.downgrade();
    let actor = Actor::new(held_in, Conversation::new(adapter), host, to_itself, asking);
    Held {
        handle: ConversationHandle {
            pressing: cell,
            commands,
        },
        lines: ProgramLines(lines),
        ends: on.spawn(actor.run(mailbox)),
    }
}

impl ProgramLines {
    pub async fn tell(&self, said: FromProgram) -> Result<(), Gone> {
        self.0.send(said).await.map_err(|_| Gone)
    }
}

impl ConversationHandle {
    /// Stops this turn and no later one. It is taken before anything that waits, and nobody has to
    /// wait for it.
    pub fn stop(&self, turn: TurnId) {
        self.pressing
            .send_modify(|pressing| pressing.stop = Some(turn));
    }

    /// The person's setting, which counts from the next answer to the program on. Switched on, it
    /// narrows the open turn; switched off, it is for the next one.
    pub fn ask(&self, asking: Asking) {
        self.pressing
            .send_modify(|pressing| pressing.asking = asking);
    }

    /// A program was started and is to be spoken to. Whether every write asks is the setting's.
    pub async fn open(&self, beginning: Beginning) -> Result<Result<(), AlreadyRuns>, Gone> {
        self.tell(|told| Command::Open(Box::new(beginning), told))
            .await
    }

    pub async fn prompt(
        &self,
        request: Request,
        terms: TurnTerms,
    ) -> Result<Result<TurnId, NotSent>, Gone> {
        self.tell(|told| Command::Prompt(request, Box::new(terms), told))
            .await
    }

    /// The person's answer to a card.
    pub async fn answer(&self, answer: PersonAnswer) -> Result<Answered, Gone> {
        self.tell(|told| Command::Answer(answer, told)).await
    }

    /// Sends the answer the judge allowed, if it still holds: the person may have switched to asking,
    /// or stopped the turn, since it was judged.
    pub async fn allow(&self, judged: JudgedAnswer) -> Result<AllowTaken, Gone> {
        self.tell(|told| Command::Allow(Box::new(judged), told))
            .await
    }

    pub async fn choose_model(&self, model: ModelId) -> Result<Result<(), NotChosen>, Gone> {
        self.tell(|told| Command::ChooseModel(model, told)).await
    }

    pub async fn choose_mode(&self, mode: ModeId) -> Result<Result<(), NotChosen>, Gone> {
        self.tell(|told| Command::ChooseMode(mode, told)).await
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
