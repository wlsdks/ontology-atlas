//! What the sources of the folder say of the questions of its saved answers, by the folder's own
//! search. A source is read once for each version of it, and only what it matched is kept.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use confined_files::VaultRoot;
use name_match::desk::{
    AskedTerms, SOURCE_BYTES_MAX, SOURCE_FILES_MAX, SourcePassage, SourceTally, plan_source_reads,
};
use open_folder::SourceFileRow;
use raw_source_text::{SourceFile, SourceFormat, UnitKind, read_whole_source, reply_for};

/// How long one answer reads sources before it tells the page what it has.
const READ_FOR: Duration = Duration::from_millis(150);
/// A source is about a question when one passage covers a quarter of it, rare words weighing more,
/// or when two passages share a word with it, or the only one it has. Measured 2026-12-24: on 48 questions it finds every
/// source about one that shares a word with it, and also names 13 in 100 of the others in a folder
/// of mixed subjects, up to 48 in 100 where every document is about one shop. A stricter rule drops
/// true ones first (`docs/improvements/reliability/an-answer-asks-when-it-should.md`).
const COVERS_AT_LEAST: f64 = 0.25;
const PASSAGES_AT_LEAST: usize = 2;

/// The letters a text is mostly written in, of those search by words can tell apart.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Writing {
    Hangul,
    Latin,
    /// Written without spaces or not split into words here, or holding no letter.
    Other,
}

impl Writing {
    fn of<'a>(texts: impl Iterator<Item = &'a str>) -> Self {
        let (mut hangul, mut latin, mut other) = (0_usize, 0_usize, 0_usize);
        for character in texts.flat_map(str::chars).filter(|it| it.is_alphabetic()) {
            match character {
                '가'..='힣' | '\u{1100}'..='\u{11ff}' | '\u{3130}'..='\u{318f}' => hangul += 1,
                'a'..='z' | 'A'..='Z' | '\u{c0}'..='\u{24f}' => latin += 1,
                _ => other += 1,
            }
        }
        if hangul > latin.max(other) {
            Self::Hangul
        } else if latin > other {
            Self::Latin
        } else {
            Self::Other
        }
    }
}

#[derive(Debug)]
struct ReadSource {
    mtime: i64,
    /// `None` when no text could be read from it.
    words: Option<Words>,
}

#[derive(Debug)]
struct Words {
    /// `None` for a file with nothing in it.
    writing: Option<Writing>,
    /// How many passages it has.
    passages: usize,
    /// What it matched of each question it was read for.
    tallies: HashMap<Arc<str>, SourceTally>,
}

#[derive(Debug, Default)]
pub(super) struct SourceWords(HashMap<Arc<str>, ReadSource>);

/// One saved question and the sources that may be about it.
#[derive(Debug)]
pub(super) struct Doubted {
    pub question: Arc<str>,
    pub sources: Vec<Arc<str>>,
}

impl SourceWords {
    /// Reads what is missing to weigh `doubted`, for a while; answers whether some is left.
    pub fn read_more(
        &mut self,
        root: &Path,
        files: &[Arc<SourceFileRow>],
        doubted: &[Doubted],
    ) -> bool {
        let held: HashMap<&str, i64> = files.iter().map(|file| (&*file.path, file.mtime)).collect();
        self.0
            .retain(|path, read| held.get(&**path) == Some(&read.mtime));
        let questions: HashSet<&Arc<str>> = doubted.iter().map(|asked| &asked.question).collect();
        for words in self.0.values_mut().filter_map(|read| read.words.as_mut()) {
            words
                .tallies
                .retain(|question, _| questions.contains(question));
        }
        let waiting: Vec<_> = planned(files, doubted)
            .into_iter()
            .filter(|file| !self.has_read(&file.path, &questions))
            .collect();
        if waiting.is_empty() {
            return false;
        }
        let Ok(root) = VaultRoot::open(root) else {
            return false;
        };
        let terms: Vec<(&Arc<str>, AskedTerms)> = questions
            .iter()
            .map(|question| (*question, AskedTerms::of(question)))
            .collect();
        let started = Instant::now();
        for (count, file) in waiting.iter().enumerate() {
            if count > 0 && started.elapsed() >= READ_FOR {
                return true;
            }
            let words = passages_of(&root, file).map(|passages| Words {
                writing: (!passages.is_empty())
                    .then(|| Writing::of(passages.iter().map(SourcePassage::text))),
                passages: passages.len(),
                tallies: terms
                    .iter()
                    .map(|(question, terms)| (Arc::clone(question), terms.tally(&passages)))
                    .collect(),
            });
            let mtime = file.mtime;
            self.0
                .insert(Arc::clone(&file.path), ReadSource { mtime, words });
        }
        false
    }

    fn has_read(&self, path: &str, questions: &HashSet<&Arc<str>>) -> bool {
        self.0.get(path).is_some_and(|read| {
            read.words.as_ref().is_none_or(|words| {
                questions
                    .iter()
                    .all(|question| words.tallies.contains_key(*question))
            })
        })
    }

    /// Those of its sources a doubted question is really about, in the order given. One that words
    /// cannot judge is among them: a source that could not be read, or one in another writing than
    /// the question. O(sources read).
    pub fn about(&self, doubted: &Doubted) -> Vec<Arc<str>> {
        let terms = AskedTerms::of(&doubted.question);
        let writing = Writing::of(std::iter::once(&*doubted.question));
        if terms.is_empty() || writing == Writing::Other {
            return doubted.sources.clone();
        }
        let (paths, tallies): (Vec<&str>, Vec<&SourceTally>) = self
            .0
            .iter()
            .filter_map(|(path, read)| {
                let tally = read.words.as_ref()?.tallies.get(&doubted.question)?;
                Some((&**path, tally))
            })
            .unzip();
        let reach: HashMap<&str, _> = paths.into_iter().zip(terms.reach(&tallies)).collect();
        let is_about = |path: &Arc<str>| {
            let read = self.0.get(path).and_then(|read| read.words.as_ref());
            let (Some(words), Some(reach)) = (read, reach.get(&**path)) else {
                return true;
            };
            words.writing.is_some_and(|written| written != writing)
                || reach.best >= COVERS_AT_LEAST
                || reach.passages >= PASSAGES_AT_LEAST.min(words.passages.max(1))
        };
        let sources = doubted.sources.iter();
        sources.filter(|path| is_about(path)).cloned().collect()
    }
}

/// The sources one weighing reads: the doubted ones, then the rest of the folder, which says how
/// rare a word is, within what one search of the desk reads. O(n log n).
fn planned<'a>(files: &'a [Arc<SourceFileRow>], doubted: &[Doubted]) -> Vec<&'a SourceFileRow> {
    let asked: HashSet<&str> = doubted
        .iter()
        .flat_map(|asked| &asked.sources)
        .map(|path| &**path)
        .collect();
    if asked.is_empty() {
        return Vec::new();
    }
    let (first, rest): (Vec<&SourceFileRow>, Vec<&SourceFileRow>) = files
        .iter()
        .map(|file| &**file)
        .filter(|file| SourceFormat::of_file(&file.path).has_reader())
        .partition(|file| asked.contains(&*file.path));
    let mut plan: Vec<&SourceFileRow> = Vec::new();
    let mut bytes = 0_u64;
    for group in [first, rest] {
        let listed: Vec<(&str, u64)> = group.iter().map(|file| (&*file.path, file.bytes)).collect();
        for at in plan_source_reads(&listed) {
            let Some(file) = group.get(at) else { continue };
            if plan.len() < SOURCE_FILES_MAX && bytes + file.bytes <= SOURCE_BYTES_MAX {
                bytes += file.bytes;
                plan.push(file);
            }
        }
    }
    plan
}

/// The citable units of a source; `None` for one that gives no text. An empty file gives none too,
/// and that is known of it.
fn passages_of(root: &VaultRoot, file: &SourceFileRow) -> Option<Vec<SourcePassage>> {
    if file.bytes == 0 {
        return Some(Vec::new());
    }
    let snapshot = root
        .confined_file(Path::new(&*file.path))?
        .read_snapshot()
        .ok()??;
    let source = SourceFile {
        relative_path: &file.path,
        bytes: &snapshot.bytes,
        byte_length: snapshot.stamp.size(),
        sha256: String::new(),
        mtime_ms: snapshot.stamp.modified_whole_milliseconds(),
    };
    let mut units = Vec::new();
    reply_for(source, |bytes, extension| {
        units = read_whole_source(bytes, extension)?.units;
        Ok(())
    })
    .ok()?;
    let passages: Vec<_> = units
        .into_iter()
        .map(|unit| SourcePassage::new(unit.anchor, unit.text, unit.kind == UnitKind::Heading))
        .collect();
    (!passages.is_empty()).then_some(passages)
}
