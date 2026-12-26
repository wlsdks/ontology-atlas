use serde::{Deserialize, Serialize};

use crate::seen::LookSeen;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActKind {
    /// The app did not run, and was opened behind the others for a look.
    Open,
    Press,
    Write,
    Set,
    Menu,
    Key,
}

/// `Sent` is written to the record before the act goes out. A step that stays so is not known.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Became {
    Sent,
    Changed,
    Nothing,
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HandStep {
    pub n: u32,
    pub act: ActKind,
    /// The part, the menu's last word, the key or the app that was opened.
    pub part: String,
    /// What was written, 80 letters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    pub became: Became,
    /// The name of the first new part that has one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub what: Option<String>,
}

/// The last text this run wrote, and what the app showed of it before.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Written {
    pub text: String,
    /// The field it went into.
    pub field: u32,
    /// The most parts that read exactly so in one look of this turn before it was written.
    pub before: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HowItEnded {
    TurnOver,
    Stopped,
    WaitsForFront,
    PermissionOff,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "is", rename_all = "snake_case")]
pub enum Ending {
    /// The only one with a tick.
    Shown {
        what: String,
        within: Option<String>,
    },
    /// Something is different, and nobody says that it is what was wanted.
    Changed {
        after: String,
        new: Option<String>,
    },
    NothingChanged {
        after: String,
    },
    CannotTell,
    OnlyLooked,
    /// `sent`: the act that was already on its way when Stop came.
    Stopped {
        sent: Option<String>,
    },
    WaitsForFront,
    PermissionOff,
}

/// `after_last` is the look the last act ended with, `last` the one Atlas takes as the turn ends.
pub fn ending(
    steps: &[HandStep],
    written: Option<&Written>,
    after_last: Option<&LookSeen>,
    last: Option<&LookSeen>,
    how: HowItEnded,
) -> Ending {
    let step = steps.last();
    match how {
        HowItEnded::Stopped => {
            let sent = step.filter(|step| step.became == Became::Sent);
            return Ending::Stopped {
                sent: sent.map(|step| step.part.clone()),
            };
        }
        HowItEnded::WaitsForFront => return Ending::WaitsForFront,
        HowItEnded::PermissionOff => return Ending::PermissionOff,
        HowItEnded::TurnOver => {}
    }
    let Some(step) = step else {
        return Ending::OnlyLooked;
    };
    let Some(last) = last.filter(|look| !look.covered) else {
        return Ending::CannotTell;
    };
    if let Some(written) = written
        && let Some(at) = shows_more_often(last, written)
    {
        return Ending::Shown {
            what: written.text.clone(),
            within: named_around(last, at),
        };
    }
    if step.became == Became::Changed
        || after_last.is_some_and(|after| reads_otherwise(after, last))
    {
        return Ending::Changed {
            after: step.part.clone(),
            new: step.what.clone(),
        };
    }
    if step.became == Became::Nothing && after_last.is_some() && !last.cut_short {
        return Ending::NothingChanged {
            after: step.part.clone(),
        };
    }
    Ending::CannotTell
}

/// The place in `look` where the text stands outside its field, if more parts read so than before.
fn shows_more_often(look: &LookSeen, written: &Written) -> Option<usize> {
    let places: Vec<usize> = reads(look, &written.text)
        .filter(|&at| {
            look.parts
                .get(at)
                .is_some_and(|part| part.id != written.field)
        })
        .collect();
    (places.len() > written.before)
        .then(|| places.last().copied())
        .flatten()
}

/// The parts that read exactly so. A cut text proves nothing.
pub fn reads<'a>(look: &'a LookSeen, text: &'a str) -> impl Iterator<Item = usize> + 'a {
    let text = text.trim();
    look.parts.iter().enumerate().filter_map(move |(at, part)| {
        let same = |told: &str| !text.is_empty() && told.trim() == text;
        (part.whole && (same(&part.name) || part.value.as_deref().is_some_and(same))).then_some(at)
    })
}

fn named_around(look: &LookSeen, at: usize) -> Option<String> {
    let mut depth = look.parts.get(at)?.depth;
    look.parts.get(..at)?.iter().rev().find_map(|part| {
        let is_around = part.depth < depth;
        depth = depth.min(part.depth);
        (is_around && !part.name.trim().is_empty()).then(|| part.name.clone())
    })
}

fn reads_otherwise(before: &LookSeen, after: &LookSeen) -> bool {
    let words = |look: &LookSeen| -> Vec<(String, String, Option<String>)> {
        let parts = look.parts.iter();
        parts
            .map(|part| (part.role.clone(), part.name.clone(), part.value.clone()))
            .collect()
    };
    words(before) != words(after)
}

#[cfg(test)]
mod tests;
