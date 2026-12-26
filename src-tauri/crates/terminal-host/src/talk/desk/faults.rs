//! What a fault of Atlas in hearing one terminal may cost: that moment, and in the end that terminal. Never
//! another one, nor the thread for good.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::time::{Instant, SystemTime};

use agent_talk::{Heard, Said, SaidAt, WhyMissed};

use super::{Come, Held, Listening, Reading, Shared, Stays, locked};

/// A terminal that faults its reader once more is heard no longer.
const MOST_FAULTS: usize = 8;

impl Listening {
    /// What was lost shows as a gap.
    pub(super) fn hear_whatever_comes(&mut self, reading: &mut Reading) -> Stays {
        if let Ok(stays) = catch_unwind(AssertUnwindSafe(|| self.hear(reading))) {
            return stays;
        }
        self.faults += 1;
        if self.faults > MOST_FAULTS {
            self.hear_no_more();
            return Stays::No;
        }
        self.held.push(Held {
            at: SaidAt::from(SystemTime::now()),
            since: Instant::now(),
            what: Come::Missed(WhyMissed::Lost),
        });
        // An end is said once, so the pass that failed may have taken it.
        let mut door = locked(&self.door);
        door.news.end = door.end;
        Stays::Yes
    }

    /// Told past all that faulted. The hooks that wait end, and what they ask stands in the terminal.
    fn hear_no_more(&self) {
        {
            let mut door = locked(&self.door);
            door.typing.is_heard_no_more();
            door.waiting.clear();
        }
        let said = vec![Heard {
            at: SaidAt::from(SystemTime::now()),
            said: Said::HeardNoMore,
        }];
        let tell = || self.talk.hear(&self.terminal, said, Instant::now());
        let _ = catch_unwind(AssertUnwindSafe(tell));
    }
}

/// Says that nobody hears any more, whatever ended the thread, so the next terminal starts another.
pub(super) struct IsHeard<'a>(pub(super) &'a Shared);

impl Drop for IsHeard<'_> {
    fn drop(&mut self) {
        self.0.to_do().is_heard = false;
    }
}
