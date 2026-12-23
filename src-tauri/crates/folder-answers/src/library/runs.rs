//! Which sources a finished compile named, from the wiki's own log.
//!
//! A source some page cites beside its own subject has no page of its own. It may still be done:
//! the agent read it and put what it says on that page. `wiki/_log.md` is what says so, since the
//! app adds a `compile` line only when a run ends well; a stopped or failed run writes none.

use std::collections::HashSet;
use std::path::Path;
use std::sync::Arc;

use confined_files::VaultRoot;
use open_folder::DocumentRow;
use wiki_pages::recorded_path;

use super::page_checks::read_text;

const LOG: &str = "wiki/_log";
/// `## [when] compile | <sources> → <pages> | <writer>`.
const RUN: &str = "] compile | ";
const WROTE: &str = " \u{2192} ";
const BETWEEN: &str = ", ";

/// The sources named, as of one version of the log.
#[derive(Debug, Default)]
pub(super) struct FinishedRuns {
    /// The log's time, or `None` without a log.
    version: Option<i64>,
    named: HashSet<Box<str>>,
    /// What each run named, whole, for a file whose own name holds the separator.
    lines: Vec<Box<str>>,
}

impl FinishedRuns {
    /// Reads the log again when it is another version. O(notes), and O(log) after a run.
    pub fn follow(&mut self, root: &Path, notes: &[Arc<DocumentRow>]) {
        let version = notes
            .iter()
            .find(|note| &*note.slug == LOG)
            .map(|note| note.mtime);
        if version == self.version {
            return;
        }
        let text = version.and_then(|_| read_text(&VaultRoot::open(root).ok()?, LOG));
        *self = text.as_deref().map_or_else(Self::default, Self::of);
        self.version = version;
    }

    fn of(log: &str) -> Self {
        let mut runs = Self::default();
        for line in log.lines().filter(|line| line.starts_with("## [")) {
            let Some((_, said)) = line.split_once(RUN) else {
                continue;
            };
            let Some((sources, _)) = said.rsplit_once(WROTE) else {
                continue;
            };
            let sources = recorded_path(sources);
            for source in sources.split(BETWEEN) {
                runs.named.insert(source.trim().into());
            }
            runs.lines.push(sources.into());
        }
        runs
    }

    pub fn has_named(&self, path: &str) -> bool {
        // The app writes a name on one line, so its runs of blanks are one.
        let path = path.split_whitespace().collect::<Vec<_>>().join(" ");
        self.named.contains(path.as_str())
            || (path.contains(BETWEEN) && self.lines.iter().any(|line| names(line, &path)))
    }
}

/// Whether `line` lists `path` whole, not as part of a longer name.
fn names(line: &str, path: &str) -> bool {
    line.match_indices(path).any(|(at, _)| {
        let before = line.get(..at).unwrap_or_default();
        let after = line.get(at + path.len()..).unwrap_or_default();
        (before.is_empty() || before.ends_with(BETWEEN))
            && (after.is_empty() || after.starts_with(BETWEEN))
    })
}

#[cfg(test)]
mod tests {
    use super::FinishedRuns;

    #[test]
    fn a_compile_line_names_its_sources_and_no_other_line_does() {
        let runs = FinishedRuns::of(
            "# Wiki log\n\n\
             ## [2026-12-23T06:29:24.040Z] compile | sources/a.md, sources/b, c.md \u{2192} a (new) | agent:claude\n\
             ## [2026-12-23T06:36:55.390Z] fix | sources/fixed.md \u{2192} a (revised) | agent:claude\n\
             compile | sources/prose.md \u{2192} a\n",
        );
        assert!(runs.has_named("sources/a.md") && runs.has_named("sources/b, c.md"));
        for other in [
            "sources/fixed.md",
            "sources/prose.md",
            "a",
            "sources/b.md",
            "c, d",
        ] {
            assert!(!runs.has_named(other), "{other}");
        }
    }
}
