//! What a name set by Atlas replaced, held in memory until Atlas closes.

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use super::own_config::LockedConfig;
use super::settings::Field;
use atlas_contract::coded_error::coded;

/// Undos held at once, the oldest forgotten first: the page offers the last one of a repository.
const HELD: usize = 32;

/// One press of Set.
#[derive(Clone)]
pub(super) struct Undo {
    pub(super) config: PathBuf,
    before: Vec<u8>,
    after: Vec<u8>,
    fields: Vec<Changed>,
}

#[derive(Clone)]
struct Changed {
    field: Field,
    /// As the file had them, `None` for a key without a value; none when it had no such setting.
    before: Vec<Option<Vec<u8>>>,
    set: String,
}

impl Undo {
    /// Read before anything is written.
    pub(super) fn before(locked: &LockedConfig<'_>) -> Result<Self, String> {
        let changed = |field| {
            Ok::<_, String>(Changed {
                field,
                before: locked.values(field)?,
                set: String::new(),
            })
        };
        Ok(Self {
            config: locked.config.clone(),
            before: locked.before.clone(),
            after: Vec::new(),
            fields: vec![changed(Field::Name)?, changed(Field::Email)?],
        })
    }

    /// With the text and the two values that Atlas leaves.
    pub(super) fn after(
        mut self,
        locked: &LockedConfig<'_>,
        set: [String; 2],
    ) -> Result<Self, String> {
        self.after = locked.text()?;
        for (changed, set) in self.fields.iter_mut().zip(set) {
            changed.set = set;
        }
        Ok(self)
    }

    /// The whole text while the file is as Atlas left it. Else one value at a time, so that every
    /// other line stays, and a value that is no longer the one Atlas set stays too.
    pub(super) fn put_back(&self, locked: &mut LockedConfig<'_>) -> Result<(), String> {
        if locked.before == self.after {
            return locked.write_whole(&self.before);
        }
        for changed in &self.fields {
            let is_ours = matches!(
                locked.values(changed.field)?.as_slice(),
                [Some(value)] if value.as_slice() == changed.set.as_bytes()
            );
            if !is_ours {
                continue;
            }
            let texts = changed.before.iter().map(|value| {
                let text = value.as_deref().map(std::str::from_utf8);
                text.and_then(Result::ok)
            });
            let texts: Option<Vec<&str>> = texts.collect();
            // Bytes that are no text cannot be handed to Git as one value.
            let texts = texts.ok_or_else(|| coded("git-command-failed", changed.field.key()))?;
            locked.replace(changed.field, &texts)?;
        }
        Ok(())
    }
}

struct Held {
    last: u32,
    undos: Vec<(u32, Undo)>,
}

static UNDOS: Mutex<Held> = Mutex::new(Held {
    last: 0,
    undos: Vec::new(),
});

fn held() -> MutexGuard<'static, Held> {
    UNDOS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The number [`kept`] takes.
pub(super) fn keep(undo: Undo) -> u32 {
    let mut held = held();
    if held.undos.len() >= HELD {
        held.undos.remove(0);
    }
    held.last += 1;
    let number = held.last;
    held.undos.push((number, undo));
    number
}

pub(super) fn kept(number: u32) -> Option<Undo> {
    let held = held();
    let mut undos = held.undos.iter();
    undos.find_map(|(kept, undo)| (*kept == number).then(|| undo.clone()))
}

pub(super) fn forget(number: u32) {
    held().undos.retain(|(kept, _)| *kept != number);
}
