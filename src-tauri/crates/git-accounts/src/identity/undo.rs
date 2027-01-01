//! What a name or an account set by Atlas replaced, held in memory until Atlas closes.

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use super::own_config::LockedConfig;
use atlas_contract::coded_error::coded;

/// Undos held at once, the oldest forgotten first: the page offers the last one of a repository.
const HELD: usize = 32;

/// One press that wrote to a repository's own settings.
#[derive(Clone)]
pub(crate) struct Undo {
    pub(crate) config: PathBuf,
    before: Vec<u8>,
    after: Vec<u8>,
    settings: Vec<Changed>,
}

#[derive(Clone)]
struct Changed {
    key: String,
    /// As the file had them, `None` for a key without a value; none when it had no such setting.
    before: Vec<Option<Vec<u8>>>,
    /// `None` where Atlas took the setting out.
    set: Option<String>,
}

impl Undo {
    /// Read before any of `keys` is written.
    pub(crate) fn before<'k>(
        locked: &LockedConfig<'_>,
        keys: impl IntoIterator<Item = &'k str>,
    ) -> Result<Self, String> {
        let changed = |key: &str| {
            Ok::<_, String>(Changed {
                key: key.to_string(),
                before: locked.values(key)?,
                set: None,
            })
        };
        Ok(Self {
            config: locked.config.clone(),
            before: locked.before.clone(),
            after: Vec::new(),
            settings: keys.into_iter().map(changed).collect::<Result<_, _>>()?,
        })
    }

    /// With the text and the values that Atlas leaves, in the order of the keys.
    pub(crate) fn after(
        mut self,
        locked: &LockedConfig<'_>,
        set: impl IntoIterator<Item = Option<String>>,
    ) -> Result<Self, String> {
        self.after = locked.text()?;
        for (changed, set) in self.settings.iter_mut().zip(set) {
            changed.set = set;
        }
        Ok(self)
    }

    pub(crate) fn holds(&self, key: &str) -> bool {
        self.settings.iter().any(|changed| changed.key == key)
    }

    /// The whole text while the file is as Atlas left it. Else one value at a time, so that every
    /// other line stays, and a value that is no longer the one Atlas set stays too: the answer names
    /// those settings.
    pub(crate) fn put_back(&self, locked: &mut LockedConfig<'_>) -> Result<Vec<&str>, String> {
        let mut left = Vec::new();
        if locked.before == self.after {
            locked.write_whole(&self.before)?;
            return Ok(left);
        }
        for changed in &self.settings {
            let now = locked.values(&changed.key)?;
            let is_ours = match (&changed.set, now.as_slice()) {
                (Some(set), [Some(value)]) => value.as_slice() == set.as_bytes(),
                (None, []) => true,
                _ => false,
            };
            if !is_ours {
                if now != changed.before {
                    left.push(changed.key.as_str());
                }
                continue;
            }
            let texts = changed.before.iter().map(|value| {
                let text = value.as_deref().map(std::str::from_utf8);
                text.and_then(Result::ok)
            });
            let texts: Option<Vec<&str>> = texts.collect();
            // Bytes that are no text cannot be handed to Git as one value.
            let texts = texts.ok_or_else(|| coded("git-command-failed", &changed.key))?;
            locked.replace(&changed.key, &texts)?;
        }
        Ok(left)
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
