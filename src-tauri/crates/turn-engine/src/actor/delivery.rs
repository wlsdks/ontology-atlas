use tokio::sync::oneshot;

use super::command::{LineId, Reached};

/// What became of what a command had for the program.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Delivery {
    /// The program has it, or there was nothing to send yet.
    Reached,
    /// The turn ended before its request was sent.
    NotSent,
    /// It was sent, and nobody can say how much of it arrived.
    Unknown,
}

/// What the conversation made of a command, told before the program has a word of it.
#[derive(Debug)]
pub struct Taken<T> {
    pub answer: T,
    delivery: oneshot::Receiver<Delivery>,
}

impl<T> Taken<T> {
    pub(super) fn new(answer: T) -> (oneshot::Sender<Delivery>, Self) {
        let (tells, delivery) = oneshot::channel();
        (tells, Self { answer, delivery })
    }

    /// Waits until the lines of the command are written or lost.
    pub async fn delivery(self) -> Delivery {
        self.delivery.await.unwrap_or(Delivery::Unknown)
    }
}

/// Lines that somebody waits for. Dropped, nobody can say what became of them.
#[derive(Debug)]
struct Waited {
    lines: Vec<LineId>,
    tells: oneshot::Sender<Delivery>,
}

/// Who waits for what is on its way to the program.
#[derive(Debug, Default)]
pub(super) struct Deliveries {
    /// The request of the open turn, which waits for its undo before it is written.
    request: Option<oneshot::Sender<Delivery>>,
    waited: Vec<Waited>,
}

impl Deliveries {
    pub(super) fn wait_for(&mut self, lines: Vec<LineId>, tells: oneshot::Sender<Delivery>) {
        if lines.is_empty() {
            let _ = tells.send(Delivery::Reached);
        } else {
            self.waited.push(Waited { lines, tells });
        }
    }

    pub(super) fn wait_for_request(&mut self, tells: oneshot::Sender<Delivery>) {
        self.request = Some(tells);
    }

    pub(super) fn request_goes(&mut self, line: LineId) {
        if let Some(tells) = self.request.take() {
            self.wait_for(vec![line], tells);
        }
    }

    pub(super) fn turn_ended(&mut self) {
        if let Some(tells) = self.request.take() {
            let _ = tells.send(Delivery::NotSent);
        }
    }

    pub(super) fn arrived(&mut self, line: LineId, reached: Reached) {
        let of_line = |waited: &mut Waited| waited.lines.contains(&line);
        for mut waited in self.waited.extract_if(.., of_line).collect::<Vec<_>>() {
            if reached != Reached::TheProgram {
                continue;
            }
            waited.lines.retain(|one| *one != line);
            self.wait_for(waited.lines, waited.tells);
        }
    }

    pub(super) fn program_ended(&mut self) {
        self.waited.clear();
    }
}
