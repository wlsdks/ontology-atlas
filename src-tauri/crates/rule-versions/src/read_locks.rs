//! Which files the person's settings keep Claude Code from reading, by its `permissions.deny`. It takes such a
//! file for no rule either, so a version holds none: from the copy it would be read after all.
//!
//! The forms are those that 2.1.358 was seen to keep (`read_locks/tests.rs`). It reads a pattern as a line of a
//! `.gitignore`, whatever the case of its letters, and `docs/**` as `docs`.

use std::path::Path;

#[derive(Debug, Clone, Default)]
pub struct ReadLocks(Vec<Lock>);

#[derive(Debug, Clone)]
struct Lock {
    begins: Begins,
    /// In lower case.
    parts: Vec<Vec<char>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Begins {
    /// `//`: at the root of the disk.
    AtTheDisk,
    AtTheProject,
    Anywhere,
}

const ANY_FOLDERS: [char; 2] = ['*', '*'];

impl ReadLocks {
    /// `patterns` are what stands in `Read(…)`, a home folder written out.
    pub fn of<'a>(patterns: impl IntoIterator<Item = &'a str>) -> Self {
        Self(patterns.into_iter().filter_map(Lock::of).collect())
    }

    /// Whether `file`, below `root`, is kept from being read.
    pub(crate) fn keep(&self, root: &Path, file: &str) -> bool {
        let below = parts_of(file);
        let whole = || {
            root.to_str()
                .map(|root| [parts_of(root), below.clone()].concat())
        };
        self.0.iter().any(|lock| match lock.begins {
            Begins::AtTheProject => lock.covers(&below),
            Begins::Anywhere => {
                (0..below.len()).any(|at| below.get(at..).is_some_and(|rest| lock.covers(rest)))
            }
            Begins::AtTheDisk => whole().is_some_and(|whole| lock.covers(&whole)),
        })
    }
}

fn parts_of(path: &str) -> Vec<Vec<char>> {
    path.split('/')
        .filter(|part| !part.is_empty())
        .map(|part| part.to_lowercase().chars().collect())
        .collect()
}

impl Lock {
    fn of(pattern: &str) -> Option<Self> {
        // It takes nothing back from another pattern.
        if pattern.starts_with('!') {
            return None;
        }
        let pattern = pattern.strip_prefix("./").unwrap_or(pattern);
        let named = pattern.strip_suffix("/**").unwrap_or(pattern);
        let named = named.strip_suffix('/').unwrap_or(named);
        if named.is_empty() {
            // `/**` and `//**` name all there is, `/` and `./` nothing.
            return pattern.ends_with("**").then(|| Self {
                begins: Begins::Anywhere,
                parts: vec![ANY_FOLDERS.to_vec()],
            });
        }
        let begins = if named.starts_with("//") {
            Begins::AtTheDisk
        } else if named.contains('/') {
            Begins::AtTheProject
        } else {
            Begins::Anywhere
        };
        let parts = parts_of(named);
        (!parts.is_empty()).then_some(Self { begins, parts })
    }

    /// Whether it names `path` or a folder that `path` is in.
    fn covers(&self, path: &[Vec<char>]) -> bool {
        let mut named = (1..=path.len()).filter_map(|many| path.get(..many));
        named.any(|named| {
            fits(
                &self.parts,
                named,
                |part| part[..] == ANY_FOLDERS,
                |part, name| {
                    fits(
                        &tokens_of(part),
                        name,
                        |one| *one == Token::Any,
                        |one, letter| one.takes(*letter),
                    )
                },
            )
        })
    }
}

/// Whether `pattern` takes the whole of `text`, where what `is_any` holds of takes any number of it. After a
/// miss only the last of those takes one more, so it is at most their product in steps.
fn fits<P, T>(
    pattern: &[P],
    text: &[T],
    is_any: impl Fn(&P) -> bool,
    takes: impl Fn(&P, &T) -> bool,
) -> bool {
    let (mut at, mut read) = (0, 0);
    let mut last_any: Option<(usize, usize)> = None;
    while let Some(next) = text.get(read) {
        match pattern.get(at) {
            Some(one) if is_any(one) => {
                last_any = Some((at, read));
                at += 1;
            }
            Some(one) if takes(one, next) => {
                at += 1;
                read += 1;
            }
            _ => {
                let Some((any, from)) = last_any else {
                    return false;
                };
                last_any = Some((any, from + 1));
                at = any + 1;
                read = from + 1;
            }
        }
    }
    pattern.get(at..).unwrap_or_default().iter().all(is_any)
}

#[derive(Debug, PartialEq, Eq)]
enum Token {
    /// Any letters of one name.
    Any,
    One,
    Letter(char),
    /// Letters from one to another.
    Among(Vec<(char, char)>),
}

impl Token {
    fn takes(&self, letter: char) -> bool {
        match self {
            Self::Any | Self::One => true,
            Self::Letter(one) => *one == letter,
            Self::Among(ranges) => ranges
                .iter()
                .any(|(from, to)| (*from..=*to).contains(&letter)),
        }
    }
}

fn tokens_of(part: &[char]) -> Vec<Token> {
    let mut tokens = Vec::new();
    let mut rest = part;
    while let Some((letter, after)) = rest.split_first() {
        let (token, after) = match (letter, after) {
            ('*', _) => (Token::Any, after),
            ('?', _) => (Token::One, after),
            ('\\', [next, after @ ..]) => (Token::Letter(*next), after),
            ('[', _) => among(after).unwrap_or((Token::Letter('['), after)),
            _ => (Token::Letter(*letter), after),
        };
        tokens.push(token);
        rest = after;
    }
    tokens
}

/// What stands behind a `[`, and what comes after it. `None` where no `]` ends it. It is no more than Claude
/// Code makes of it: `!` and `^` turn nothing round there, and `]` ends it wherever it stands.
fn among(rest: &[char]) -> Option<(Token, &[char])> {
    let ends = rest.iter().position(|one| *one == ']')?;
    let (mut letters, after) = (rest.get(..ends)?, rest.get(ends + 1..)?);
    let mut ranges = Vec::new();
    loop {
        letters = match letters {
            [from, '-', to, others @ ..] => {
                ranges.push((*from, *to));
                others
            }
            [one, others @ ..] => {
                ranges.push((*one, *one));
                others
            }
            [] => return Some((Token::Among(ranges), after)),
        };
    }
}

#[cfg(test)]
mod tests;
