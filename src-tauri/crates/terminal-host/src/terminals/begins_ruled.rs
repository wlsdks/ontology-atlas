//! The first moments of a run whose rules Atlas names: whether its hooks are heard at all, and its first
//! message where that waits for them.

use std::sync::{Arc, Weak};
use std::thread;
use std::time::{Duration, Instant};

use agent_talk::WhyNotEntered;
use agent_talk::program::Look;

use super::Terminal;
use crate::sending::{NotTyped, OwnMessage, Sent};
use crate::talk::HookDoor;

const LOOK_GAP: Duration = Duration::from_millis(100);
/// While a question stands, as whether the folder is trusted, only the person goes on.
const LATER_LOOK_GAP: Duration = Duration::from_secs(1);
const LOOKS_OFTEN_FOR: Duration = Duration::from_secs(30);
/// How long after its first report an agent is looked for that its shell was not yet seen to put in front.
const LOOKS_FOR_THE_AGENT: Duration = Duration::from_secs(5);
/// Something may stand in the way of the message for a moment, as a notice that is drawn.
const TRIES_FOR: Duration = Duration::from_mins(1);

pub(super) fn watch(terminal: &Arc<Terminal>, first: Option<OwnMessage>) -> std::io::Result<()> {
    if let (Some(first), Some(hooks)) = (&first, terminal.hooks()) {
        hooks.is_sent_later(first);
    }
    // Held weakly, so a terminal that is forgotten goes.
    let terminal = Arc::downgrade(terminal);
    let watches = move || {
        let mut is_found = false;
        let is_heard = until_heard(&terminal, &mut is_found);
        begins(&terminal, is_heard, first);
        // The message did not wait for it.
        if is_heard && !is_found {
            looks_for_the_agent(&terminal);
        }
    };
    thread::Builder::new()
        .name("agent begins".into())
        .spawn(watches)
        .map(drop)
}

fn begins(terminal: &Weak<Terminal>, is_heard: bool, first: Option<OwnMessage>) {
    let Some(terminal) = terminal.upgrade() else {
        return;
    };
    let Some(hooks) = terminal.hooks() else {
        return;
    };
    if !is_heard && !hooks.has_ended() {
        hooks.tells_nothing();
    }
    if let Some(first) = first {
        if is_heard {
            send(&terminal, hooks, &first);
        } else if hooks.has_ended() {
            hooks.is_not_sent(&first, WhyNotEntered::Gone);
        } else {
            hooks.is_not_sent(&first, WhyNotEntered::NothingHolds);
        }
    }
}

/// No as well once it ended, or its input line stands and nothing was heard.
fn until_heard(terminal: &Weak<Terminal>, is_found: &mut bool) -> bool {
    let since = Instant::now();
    let mut line_since = None;
    let mut asked = None;
    loop {
        {
            let Some(terminal) = terminal.upgrade() else {
                return false;
            };
            let Some(hooks) = terminal.hooks() else {
                return false;
            };
            // Before the hooks are looked at: one that is heard is of an agent that runs already.
            let is_heard = hooks.is_heard();
            if !*is_found && let Some(agent) = terminal.agent_process() {
                hooks.runs_as(agent);
                *is_found = true;
            }
            if is_heard {
                return true;
            }
            if hooks.has_ended() || terminal.has_ended() {
                return false;
            }
            let drawn = terminal.hand().drawn();
            let look = drawn.look();
            let asks = drawn.first_question();
            if asks != asked {
                hooks.asks_first(asks);
                asked = asks;
            }
            if matches!(look, Look::EmptyLine | Look::Words(_)) {
                let line_since: Instant = *line_since.get_or_insert_with(Instant::now);
                if line_since.elapsed() >= hooks.is_heard_within() {
                    return false;
                }
            } else {
                line_since = None;
            }
        }
        thread::sleep(if since.elapsed() < LOOKS_OFTEN_FOR {
            LOOK_GAP
        } else {
            LATER_LOOK_GAP
        });
    }
}

fn looks_for_the_agent(terminal: &Weak<Terminal>) {
    let until = Instant::now() + LOOKS_FOR_THE_AGENT;
    while Instant::now() < until {
        {
            let Some(terminal) = terminal.upgrade() else {
                return;
            };
            let Some(hooks) = terminal.hooks().filter(|hooks| !hooks.has_ended()) else {
                return;
            };
            if let Some(agent) = terminal.agent_process() {
                return hooks.runs_as(agent);
            }
        }
        thread::sleep(LOOK_GAP);
    }
}

fn send(terminal: &Arc<Terminal>, hooks: &HookDoor, first: &OwnMessage) {
    let until = Instant::now() + TRIES_FOR;
    loop {
        let why = match terminal.send(hooks, first) {
            Ok(Sent::TypedOnly) => WhyNotEntered::NotThere,
            Ok(_) => return,
            Err(NotTyped::Gone) => WhyNotEntered::Gone,
            Err(_) if Instant::now() < until && !hooks.has_ended() => {
                thread::sleep(LOOK_GAP);
                continue;
            }
            Err(NotTyped::Asks) => WhyNotEntered::Asks,
            Err(NotTyped::MenuStands) => WhyNotEntered::MenuStands,
            Err(NotTyped::HalfTyped | NotTyped::JustTyped) => WhyNotEntered::PersonTyped,
            Err(_) => WhyNotEntered::LineNotFound,
        };
        return hooks.is_not_sent(first, why);
    }
}
