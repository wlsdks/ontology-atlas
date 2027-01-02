//! A conversation that nobody told Atlas the name of, found by where and when it began.

use std::path::Path;

use agent_talk::KeptSession;
use agent_talk::program::{BegunIn, TalkProgram};
use confined_files::{ProbeFolder, is_same_folder};

/// The first line of a file has the program's whole instructions in it.
const FIRST_LINE_WITHIN: u64 = 256 * 1024;
const LOOKED_AT_MOST: usize = 500;

/// The first conversation that a person began in `folder` at `since` or later, in milliseconds since the epoch.
/// Only the beginning of a file is read, and only of one written to since.
pub(crate) fn first_begun_in(
    program: &dyn TalkProgram,
    home: &Path,
    folder: &Path,
    since: i64,
) -> Option<KeptSession> {
    // By the name the program itself gives, also where that leads to another disk.
    let days = home.join(program.keeps_by_day_in()?);
    let kept = ProbeFolder::open(&days).ok()?;
    let is_later = |one: &String| {
        let facts = kept.facts(one).ok().flatten();
        facts.is_some_and(|facts| facts.modified_ms >= since)
    };
    let below = |one: &String| in_order(&kept, one);
    let files = in_order(&kept, "")
        .into_iter()
        .flat_map(|year| below(&year))
        .flat_map(|month| below(&month))
        .filter(is_later)
        .flat_map(|day| below(&day));
    let mut files = files.filter(is_later).take(LOOKED_AT_MOST);
    files.find_map(|file| {
        let beginning = kept.read_prefix(&file, FIRST_LINE_WITHIN).ok()?;
        let begun = program.begun_in(&beginning)?;
        let is_it = began_at(&begun)? >= since && is_same_folder(&begun.folder, folder);
        is_it.then(|| KeptSession {
            name: begun.session,
            file: Some(days.join(&file)),
        })
    })
}

fn began_at(begun: &BegunIn) -> Option<i64> {
    Some(begun.at.moment()?.epoch_ms())
}

/// What stands below, by its path from the top. Each name begins with when it was made.
fn in_order(kept: &ProbeFolder, below: &str) -> Vec<String> {
    let mut names: Vec<String> = kept
        .list(below)
        .unwrap_or_default()
        .into_iter()
        .map(|entry| match below {
            "" => entry.name,
            below => format!("{below}/{}", entry.name),
        })
        .collect();
    names.sort_unstable();
    names
}

#[cfg(test)]
#[path = "begun_tests.rs"]
mod tests;
