use std::future::{Future, poll_fn};
use std::pin::pin;
use std::task::Poll;

use tokio::sync::{mpsc, watch};
use tokio::time::{Instant, sleep_until};

#[cfg(test)]
mod tests;

/// How many inputs wait before whoever sends one waits too.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Waiting {
    pub commands: usize,
    pub lines: usize,
}

/// What reaches one actor, the most pressing first: its cell, then a command, then a line of the
/// program it holds. So a stop passes whatever the program still has to say, and a program that
/// talks without end is read no faster than its actor goes.
#[derive(Debug)]
pub struct Mailbox<Cell, Command, Line> {
    cell: watch::Receiver<Cell>,
    commands: mpsc::Receiver<Command>,
    lines: mpsc::Receiver<Line>,
}

/// Where others leave what an actor is to hear.
#[derive(Debug)]
pub struct Address<Cell, Command, Line> {
    /// Written at once, however busy the actor is. The last value counts.
    pub cell: watch::Sender<Cell>,
    pub commands: mpsc::Sender<Command>,
    pub lines: mpsc::Sender<Line>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Next<Command, Line> {
    /// [`Mailbox::cell`] has changed.
    Cell,
    Command(Command),
    Line(Line),
    /// The deadline has passed.
    Time,
    /// Nobody can send a command any more, and none waits.
    Closed,
}

impl<Cell, Command, Line> Mailbox<Cell, Command, Line> {
    pub fn new(cell: Cell, waiting: Waiting) -> (Address<Cell, Command, Line>, Self) {
        let (cell, cell_read) = watch::channel(cell);
        let (commands, commands_read) = mpsc::channel(waiting.commands);
        let (lines, lines_read) = mpsc::channel(waiting.lines);
        let address = Address {
            cell,
            commands,
            lines,
        };
        let mailbox = Self {
            cell: cell_read,
            commands: commands_read,
            lines: lines_read,
        };
        (address, mailbox)
    }

    /// What the cell holds now, which then counts as heard.
    pub fn cell(&mut self) -> watch::Ref<'_, Cell> {
        self.cell.borrow_and_update()
    }

    /// The next input and when it was taken. `deadline` comes before a line, or a program that
    /// talks without end would put it off.
    pub async fn next(
        &mut self,
        deadline: Option<std::time::Instant>,
    ) -> (Next<Command, Line>, std::time::Instant) {
        let next = self.wait(deadline).await;
        (next, Instant::now().into_std())
    }

    async fn wait(&mut self, deadline: Option<std::time::Instant>) -> Next<Command, Line> {
        let mut changed = pin!(self.cell.changed());
        let mut is_cell_open = true;
        let mut time = pin!(async {
            match deadline {
                Some(deadline) => sleep_until(Instant::from_std(deadline)).await,
                None => std::future::pending().await,
            }
        });
        poll_fn(|context| {
            if is_cell_open && let Poll::Ready(changed) = changed.as_mut().poll(context) {
                if changed.is_ok() {
                    return Poll::Ready(Next::Cell);
                }
                is_cell_open = false;
            }
            if let Poll::Ready(command) = self.commands.poll_recv(context) {
                return Poll::Ready(command.map_or(Next::Closed, Next::Command));
            }
            if time.as_mut().poll(context).is_ready() {
                return Poll::Ready(Next::Time);
            }
            match self.lines.poll_recv(context) {
                Poll::Ready(Some(line)) => Poll::Ready(Next::Line(line)),
                // No program is held now, and another may be.
                Poll::Ready(None) | Poll::Pending => Poll::Pending,
            }
        })
        .await
    }
}
