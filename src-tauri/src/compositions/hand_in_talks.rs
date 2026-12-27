//! Hands each agent the hand: the one place that knows both the desk, which decides its calls, and the
//! door they arrive by. An agent process gets a door of its own as it starts.

use std::path::PathBuf;
use std::sync::Arc;

use serde_json::json;
use turn_door::{AnswersTurn, Door, HandFor, HandOver};

use crate::mac_hand::{Desk, IS_OFFERED, SERVER};

/// The desk stands behind every door. `atlas_program` finds the server program Atlas ships, which only
/// joins the agent to its door.
pub(crate) fn hand_for(
    desk: &Desk,
    atlas_program: impl Fn() -> Option<PathBuf> + Send + Sync + 'static,
) -> HandFor {
    if !IS_OFFERED {
        return Arc::new(|| None);
    }
    through(Arc::new(desk.clone()), atlas_program)
}

/// Sockets of an Atlas that did not end by itself.
pub(crate) fn clear_what_a_crash_left() {
    if IS_OFFERED {
        Door::clear_what_a_crash_left();
    }
}

fn through(
    desk: Arc<dyn AnswersTurn>,
    atlas_program: impl Fn() -> Option<PathBuf> + Send + Sync + 'static,
) -> HandFor {
    let doors = Door::default();
    Arc::new(move || {
        let program = atlas_program()?;
        let door = doors
            .open(Arc::clone(&desk))
            .inspect_err(|error| log::warn!("no door opens for the hand: {error}"))
            .ok()?;
        let entry = json!({
            "type": "stdio", "command": program, "args": ["--relay", door.socket()], "env": {},
        });
        Some(HandOver {
            name: SERVER,
            entry,
            door,
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_agent_is_handed_anything_in_a_build_that_offers_no_hand() {
        let handed = hand_for(&Desk::default(), || Some("/atlas/server".into()))();
        assert!(IS_OFFERED || handed.is_none());
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn an_agent_is_handed_the_relay_to_a_door_of_its_own() {
        let hand_for = through(Arc::new(Desk::default()), || Some("/atlas/server".into()));
        let (one, other) = (hand_for().unwrap(), hand_for().unwrap());
        assert_ne!(one.door.socket(), other.door.socket());
        let args = ["--relay", one.door.socket().to_str().unwrap()];
        let entry = json!({
            "type": "stdio", "command": "/atlas/server", "args": args, "env": {},
        });
        assert_eq!(one.name, "atlas-hand");
        assert_eq!(one.entry, entry);
        assert!(through(Arc::new(Desk::default()), || None)().is_none());
    }
}
