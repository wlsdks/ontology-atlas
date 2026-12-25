//! Which families a file can hold, told from its text before it is parsed. A row matches names as
//! they are written, so a file that spells none of them holds none.

use super::rules::{CommentTest, comment_rules};
use super::timer;

/// The families worth reading a file's syntax tree for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Spelled {
    pub timers: bool,
    pub catches: bool,
    pub comments: bool,
}

impl Spelled {
    pub fn in_text(source: &str) -> Self {
        Self {
            timers: timer::NAMES_OF_A_DEFERRAL
                .iter()
                .any(|name| source.contains(name)),
            catches: spells_a_catch(source),
            comments: comment_rules().iter().any(|(_, test)| {
                let CommentTest::Directive { prefix } = test;
                source.contains(prefix.as_str())
            }),
        }
    }

    pub fn nothing(self) -> bool {
        !(self.timers || self.catches || self.comments)
    }
}

/// Whether a `catch` here may be a call of `.catch` or a block with nothing in it.
fn spells_a_catch(source: &str) -> bool {
    source.match_indices("catch").any(|(at, word)| {
        let (before, after) = (&source[..at], &source[at + word.len()..]);
        if before.ends_with(is_in_a_name) || after.starts_with(is_in_a_name) {
            return false;
        }
        let after = after.trim_start_matches(is_space);
        // Both forms go on with a mark: `catch (`, `catch {`, `catch<T>(`, `catch?.(`.
        let is_prose = after.starts_with(is_in_a_name);
        let ends_a_try = before.trim_end_matches(is_space).ends_with('}');
        !(is_prose && !ends_a_try || ends_a_try && opens_a_block_with_something(after))
    })
}

fn is_in_a_name(letter: char) -> bool {
    letter.is_alphanumeric() || matches!(letter, '_' | '$')
}

/// JavaScript's spaces and the two unseen letters its grammar here passes over like one.
fn is_space(letter: char) -> bool {
    letter.is_whitespace() || matches!(letter, '\u{feff}' | '\u{200b}' | '\u{2060}')
}

/// Whether `after`, what follows the `catch` of a `try`, plainly opens a block that is not empty.
fn opens_a_block_with_something(after: &str) -> bool {
    let block = match after.strip_prefix('(') {
        // A plain name with or without a type; anything else is read from the tree.
        Some(bound) => bound.split_once(')').and_then(|(name, block)| {
            let plain = |c: char| is_in_a_name(c) || c.is_whitespace() || c == ':';
            name.chars()
                .all(plain)
                .then(|| block.trim_start_matches(is_space))
        }),
        None => Some(after),
    };
    block
        .and_then(|block| block.strip_prefix('{'))
        .is_some_and(|inside| !inside.trim_start_matches(is_space).starts_with('}'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_catch_is_read_unless_its_block_plainly_holds_something() {
        for source in [
            "load().catch(() => null)",
            "load()\n  .catch (() => {})",
            "load().catch<null>(() => null)",
            "load()?.catch?.(() => null)",
            "load().catch/* why */(() => null)",
            "try { a() } catch {}",
            "try { a() } catch (error) {\n}",
            "try { a() } catch {\u{feff}}",
            "try { a() }\u{200b}catch {\u{2060}}",
            "try { a() } catch e {}",
            "try { a() } catch ({ message }) {}",
            "try { a() } catch /* why */ (error) {}",
            "try { a() } /* why */ catch (error) {}",
            "try { a() } catch (error) { b() }\ntry { a() } catch {}",
        ] {
            assert!(spells_a_catch(source), "{source} is not read");
        }
        for source in [
            "try { a() } catch (error) { report(error) }",
            "try { a() } catch (error: unknown) {\n  // nothing to do\n}",
            "try { a() } catch { b() }",
            "// Rejections catch up later.",
            "dispatch(caught); const catchAll = 1;",
        ] {
            assert!(!spells_a_catch(source), "{source} is read");
        }
    }
}
