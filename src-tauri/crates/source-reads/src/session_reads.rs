//! The source lines this server served through `sourceReads`, each file with the line ranges and
//! symbols read. Outlines are not reads. The depth check asks this record, not a node's wording,
//! which lines were read.
//!
//! Over stdio one server process serves one client connection and the transport carries no session
//! id, so the process is the session: a restarted server has no record and says so. Files are
//! keyed by their real absolute path, so a read made with `rootPath` at a package folder counts for
//! the repository it sits in, and the path the server cited under that folder still names the
//! file.
//!
//! A range is recorded from the text that was served (its hash) and the stamp of the file version
//! it came from, both taken when the file was read, so the record never describes bytes the agent
//! did not see. A range counts while the file's stamp is the one it was served from; when the stamp
//! has moved the file is read again, outside the lock, and the range counts only if its lines still
//! hash the same.

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::{FileStamp, PlainParts, SourceRoot, sha256_digest};

use crate::opened_file::MAX_FILE_BYTES;
use crate::source_lines::{SourceLines, decode_source};
use crate::source_row::{ContextRole, ServedVersion, SourceEvidence, SourceRow};

const FILE_LIMIT: usize = 20_000;
/// Past it the range served longest ago is forgotten.
const RANGES_PER_FILE: usize = 256;

/// A range of lines this session served, with what served it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReadRange {
    pub start_line: usize,
    pub end_line: usize,
    /// The symbol whose read served the range.
    pub symbol: Option<String>,
    /// The read that served it, `path:L1-L9`, when a symbol read did.
    pub read: Option<String>,
    /// A context part's role, when the range came as context.
    pub role: Option<ContextRole>,
    pub by_name: bool,
    served: ServedVersion,
}

struct FileEntry {
    ranges: Vec<ReadRange>,
    roots: Vec<PathBuf>,
    /// The [`Files::clock`] of the file's latest recording.
    recorded: u64,
}

/// The files read, and the order they were last recorded in. Past [`FILE_LIMIT`] files the one
/// recorded longest ago is forgotten. Recording a file again does not look for its place in the
/// order: it is added at the end, and the older place is skipped when it reaches the front. So
/// recording costs the same however many files are held, where moving the file to the end of a
/// list costs the length of the list.
#[derive(Default)]
struct Files {
    entries: HashMap<PathBuf, FileEntry>,
    /// Every recording, oldest first, with the clock it was made at; a recording whose file has
    /// been recorded since, or forgotten, is stale.
    order: VecDeque<(u64, PathBuf)>,
    clock: u64,
}

impl Files {
    fn is_current(&self, recorded: u64, path: &Path) -> bool {
        self.entries
            .get(path)
            .is_some_and(|entry| entry.recorded == recorded)
    }

    fn record(&mut self, absolute: PathBuf, root: &Path, range: ReadRange) {
        self.clock += 1;
        let recorded = self.clock;
        let entry = self
            .entries
            .entry(absolute.clone())
            .or_insert_with(|| FileEntry {
                ranges: Vec::new(),
                roots: Vec::new(),
                recorded,
            });
        entry.recorded = recorded;
        if !entry.roots.iter().any(|held| held == root) {
            entry.roots.push(root.to_path_buf());
        }
        if !entry.ranges.contains(&range) {
            if entry.ranges.len() >= RANGES_PER_FILE {
                entry.ranges.remove(0);
            }
            entry.ranges.push(range);
        }
        self.order.push_back((recorded, absolute));
        if self.entries.len() > FILE_LIMIT {
            while let Some((recorded, path)) = self.order.pop_front() {
                if self.is_current(recorded, &path) {
                    self.entries.remove(&path);
                    break;
                }
            }
        }
        // Stale places are dropped once they outnumber the files: each drop follows at least as
        // many recordings as it looks at.
        if self.order.len() > 2 * self.entries.len() + 64 {
            let order = std::mem::take(&mut self.order);
            self.order = order
                .into_iter()
                .filter(|(recorded, path)| self.is_current(*recorded, path))
                .collect();
        }
    }
}

/// The reads of one session. Held by the server; every call that serves source lines records here.
#[derive(Default)]
pub struct SessionReads {
    files: Mutex<Files>,
}

/// Repository-relative `/` path to the ranges read inside a root whose lines are unchanged, and
/// the file a path cited below a sub-root names. Equal records hold the same reads, so a judgement
/// made from one is the judgement of the other.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct ReadsUnder {
    pub reads: HashMap<String, Vec<ReadRange>>,
    pub cited: HashMap<String, String>,
}

impl ReadsUnder {
    /// The repository path a cited path names: itself, or the file a sub-root read cited that way.
    pub fn read_path<'a>(&'a self, path: &'a str) -> &'a str {
        self.cited.get(path).map_or(path, String::as_str)
    }
}

fn below(root: &Path, absolute: &Path) -> Option<String> {
    let relative = absolute.strip_prefix(root).ok()?;
    let parts: Vec<String> = relative
        .components()
        .map(|part| part.as_os_str().to_string_lossy().into_owned())
        .collect();
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// The hash of the lines from `start_line` to `end_line`, joined as a read serves them.
fn hash_of_lines(lines: &SourceLines, start_line: usize, end_line: usize) -> [u8; 32] {
    let run = lines
        .lines()
        .between(start_line.saturating_sub(1), end_line);
    sha256_digest(run.joined().as_bytes())
}

/// What the file is now, read once for every range of it that needs a look.
struct CurrentFile {
    stamp: FileStamp,
    lines: SourceLines,
}

fn read_current(root: &SourceRoot, relative: &str) -> Option<CurrentFile> {
    let parts: Vec<&str> = relative.split('/').collect();
    let file = root
        .read_repository_file(&PlainParts::new(&parts).ok()?, MAX_FILE_BYTES as u64)
        .ok()?;
    let text = decode_source(&file.bytes)?;
    Some(CurrentFile {
        stamp: file.stamp,
        lines: SourceLines::new(text),
    })
}

/// What looking at one file's ranges found: the ranges that no longer count, and the ranges whose
/// stamp moved but whose lines read the same, with the stamp they now stand on.
#[derive(Default)]
struct Judged {
    gone: Vec<ReadRange>,
    refreshed: Vec<(ReadRange, FileStamp)>,
}

fn judge(root: &SourceRoot, relative: &str, ranges: &[ReadRange]) -> Judged {
    let parts: Vec<&str> = relative.split('/').collect();
    let stamp = root.repository_file_stamp(&parts);
    let mut judged = Judged::default();
    let mut current: Option<Option<CurrentFile>> = None;
    for range in ranges {
        if stamp == Some(range.served.file_stamp) && range.served.file_settled {
            continue;
        }
        let file = current.get_or_insert_with(|| read_current(root, relative));
        match file {
            Some(file)
                if hash_of_lines(&file.lines, range.start_line, range.end_line)
                    == range.served.text_sha256 =>
            {
                judged.refreshed.push((range.clone(), file.stamp));
            }
            _ => judged.gone.push(range.clone()),
        }
    }
    judged
}

fn locked(files: &Mutex<Files>) -> MutexGuard<'_, Files> {
    files.lock().unwrap_or_else(PoisonError::into_inner)
}

impl SessionReads {
    pub fn new() -> Self {
        Self::default()
    }

    /// Records every delivered line range, symbol read and context part of `evidence`. Nothing is
    /// read from the disk: each range carries the version it was served from.
    pub fn record(&self, root: &SourceRoot, evidence: &SourceEvidence) {
        let mut additions: Vec<(String, ReadRange)> = Vec::new();
        for row in &evidence.rows {
            let SourceRow::Read(read) = row else { continue };
            let served = format!("{}:L{}-L{}", read.path, read.start_line, read.end_line);
            let read_tag = read.symbol.as_ref().map(|_| served.clone());
            additions.push((
                read.path.clone(),
                ReadRange {
                    start_line: read.start_line,
                    end_line: read.end_line,
                    symbol: read.symbol.clone(),
                    read: read_tag.clone(),
                    role: None,
                    by_name: false,
                    served: read.served.clone(),
                },
            ));
            for part in &read.context {
                additions.push((
                    part.path.clone(),
                    ReadRange {
                        start_line: part.start_line,
                        end_line: part.end_line,
                        symbol: Some(part.symbol.clone()),
                        read: read_tag.clone(),
                        role: Some(part.role),
                        by_name: part.by_name,
                        served: part.served.clone(),
                    },
                ));
            }
        }
        let mut files = locked(&self.files);
        for (path, range) in additions {
            if path.is_empty() || path.starts_with('/') || path.split('/').any(|part| part == "..")
            {
                continue;
            }
            let absolute = path
                .split('/')
                .fold(root.as_path().to_path_buf(), |joined, part| {
                    joined.join(part)
                });
            files.record(absolute, root.as_path(), range);
        }
    }

    /// The ranges served inside `root` whose lines are unchanged; a file with none left is
    /// forgotten. The files are looked at without the lock held, so a call that records is never
    /// kept waiting for the disk.
    pub fn reads_under(&self, root: &SourceRoot) -> ReadsUnder {
        let held: Vec<(PathBuf, String, Vec<ReadRange>, Vec<PathBuf>)> = {
            let files = locked(&self.files);
            files
                .entries
                .iter()
                .filter_map(|(absolute, entry)| {
                    let relative = below(root.as_path(), absolute)?;
                    Some((
                        absolute.clone(),
                        relative,
                        entry.ranges.clone(),
                        entry.roots.clone(),
                    ))
                })
                .collect()
        };
        let judgements: Vec<Judged> = held
            .iter()
            .map(|(_, relative, ranges, _)| judge(root, relative, ranges))
            .collect();
        let mut kept: Vec<(String, Vec<ReadRange>, PathBuf, Vec<PathBuf>)> = Vec::new();
        {
            let mut files = locked(&self.files);
            for ((absolute, relative, ranges, roots), judged) in held.into_iter().zip(judgements) {
                let Some(entry) = files.entries.get_mut(&absolute) else {
                    continue;
                };
                entry.ranges.retain(|range| !judged.gone.contains(range));
                for (before, stamp) in &judged.refreshed {
                    if let Some(range) = entry.ranges.iter_mut().find(|range| *range == before) {
                        range.served.file_stamp = *stamp;
                    }
                }
                if entry.ranges.is_empty() {
                    files.entries.remove(&absolute);
                    continue;
                }
                let counted: Vec<ReadRange> = ranges
                    .into_iter()
                    .filter(|range| !judged.gone.contains(range))
                    .collect();
                kept.push((relative, counted, absolute, roots));
            }
        }
        let mut under = ReadsUnder::default();
        for (relative, ranges, absolute, roots) in kept {
            for read_root in roots {
                if read_root.as_path() == root.as_path() {
                    continue;
                }
                if let Some(alias) = below(&read_root, &absolute) {
                    under.cited.entry(alias).or_insert_with(|| relative.clone());
                }
            }
            under.reads.insert(relative, ranges);
        }
        let cited: Vec<(String, String)> = under
            .cited
            .iter()
            .map(|(alias, path)| (alias.clone(), path.clone()))
            .collect();
        for (alias, path) in cited {
            if under.reads.contains_key(&alias) {
                under.cited.remove(&alias);
            } else if let Some(ranges) = under.reads.get(&path).cloned() {
                under.reads.insert(alias, ranges);
            }
        }
        under
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ReadRequest, parse_source_reads, read_source_evidence};
    use confined_files::ScanRoots;

    #[expect(
        clippy::disallowed_methods,
        reason = "a test plants the file whose read is recorded"
    )]
    fn served_range() -> (tempfile::TempDir, ReadRange) {
        let base = tempfile::tempdir().expect("temp dir");
        let folder = std::fs::canonicalize(base.path()).expect("real");
        std::fs::write(folder.join("a.ts"), "export const a = 1;\n").expect("file");
        let root = ScanRoots::new(folder.clone(), folder.clone())
            .expect("roots")
            .allow(&folder, "rootPath")
            .expect("allowed");
        let selectors = parse_source_reads(
            &serde_json::json!([{ "path": "a.ts", "startLine": 1, "maxLines": 1 }]),
        )
        .expect("selectors");
        let evidence = read_source_evidence(&ReadRequest {
            root: &root,
            selectors: &selectors,
            ignore: &[],
            vault_exclusion: None,
            current_survey: &|| None,
            cancelled: &|| false,
        });
        let Some(SourceRow::Read(read)) = evidence.rows.first() else {
            panic!("the line is served");
        };
        let range = ReadRange {
            start_line: 1,
            end_line: 1,
            symbol: None,
            read: None,
            role: None,
            by_name: false,
            served: read.served.clone(),
        };
        (base, range)
    }

    fn path(at: usize) -> PathBuf {
        PathBuf::from(format!("/repo/f{at}.ts"))
    }

    #[test]
    fn past_the_limit_the_file_recorded_longest_ago_is_forgotten() {
        let (_base, range) = served_range();
        let mut files = Files::default();
        let root = Path::new("/repo");
        for at in 0..FILE_LIMIT {
            files.record(path(at), root, range.clone());
        }
        // Read again, so no longer the oldest.
        files.record(path(0), root, range.clone());
        files.record(path(FILE_LIMIT), root, range.clone());
        assert_eq!(files.entries.len(), FILE_LIMIT);
        assert!(files.entries.contains_key(&path(0)));
        assert!(
            !files.entries.contains_key(&path(1)),
            "f1 is now the oldest"
        );
        files.record(path(FILE_LIMIT + 1), root, range);
        assert!(!files.entries.contains_key(&path(2)));
        assert!(files.entries.contains_key(&path(0)));
    }

    #[test]
    fn a_range_served_again_and_again_takes_no_room_from_a_later_one() {
        let (_base, range) = served_range();
        let mut files = Files::default();
        let ranges_after = |files: &mut Files, range: ReadRange| {
            files.record(path(0), Path::new("/repo"), range);
            let entry = files.entries.get(&path(0)).expect("recorded");
            (entry.ranges.len(), entry.ranges.last().cloned())
        };
        for _ in 0..=RANGES_PER_FILE {
            assert_eq!(ranges_after(&mut files, range.clone()).0, 1);
        }
        for end_line in 2..RANGES_PER_FILE + 10 {
            let later = ReadRange {
                end_line,
                ..range.clone()
            };
            let (kept, last) = ranges_after(&mut files, later.clone());
            assert!(kept <= RANGES_PER_FILE);
            assert_eq!(last, Some(later));
        }
    }

    #[test]
    fn recording_one_file_again_and_again_keeps_the_order_as_short_as_the_files() {
        let (_base, range) = served_range();
        let mut files = Files::default();
        let root = Path::new("/repo");
        for at in 0..10_000 {
            files.record(path(at % 3), root, range.clone());
            assert!(files.order.len() <= 2 * files.entries.len() + 64);
        }
        assert_eq!(files.entries.len(), 3);
    }
}
