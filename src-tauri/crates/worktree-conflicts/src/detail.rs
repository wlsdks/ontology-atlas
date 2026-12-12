//! What the page shows for each file a trial merge stopped on. All the files of a pair share each
//! run, so a pair costs the same few processes whether one file collides or forty.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use hardened_git::{CommitId, GitOutput};

use crate::branches::Changes;
use crate::git::{Git, NoAnswer};
use crate::hunks::{cut, hunks, Change};
use crate::payload::{ConflictCommit, ConflictFile, ConflictFileKind};
use crate::trial::{Entry, Stages, TrialObjects};

const COMMITS_PER_SIDE: usize = 3;
const CHARS_PER_SUBJECT: usize = 200;
/// Git calls a file binary when these first bytes hold a NUL.
const BINARY_PROBE: usize = 8000;

/// A described file with the bytes of its path, which the payload shows as text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NamedFile {
    pub(crate) path: Vec<u8>,
    pub(crate) shown: ConflictFile,
}

/// The two commits of a pair and what each branch changed since it left the base branch.
pub(crate) struct Sides<'a> {
    pub(crate) a: &'a CommitId,
    pub(crate) b: &'a CommitId,
    pub(crate) changes_a: &'a Changes,
    pub(crate) changes_b: &'a Changes,
    pub(crate) holds_secrets: &'a (dyn Fn(&str) -> bool + Sync),
}

struct Asked<'a> {
    path: &'a Vec<u8>,
    /// The name before one side renamed it, when Git met it under the new one.
    old_name: Option<&'a Vec<u8>>,
    stages: &'a Stages,
}

type Texts = HashMap<String, Vec<u8>>;

pub(crate) fn describe(
    git: &Git,
    objects: &TrialObjects,
    sides: &Sides<'_>,
    stopped_on: &BTreeMap<Vec<u8>, Stages>,
) -> Result<Vec<NamedFile>, NoAnswer> {
    // A file both sides renamed, each to another name, is listed under those two names.
    let has_a_side = |stages: &&Stages| stages.a.is_some() || stages.b.is_some();
    let only_before = !stopped_on.values().any(|stages| has_a_side(&stages));
    let asked: Vec<Asked<'_>> = stopped_on
        .iter()
        .filter(|(_, stages)| only_before || has_a_side(stages))
        .map(|(path, stages)| Asked {
            path,
            old_name: old_name(path, stages, sides),
            stages,
        })
        .collect();

    let mut kinds: Vec<ConflictFileKind> = asked
        .iter()
        .map(|file| kind_by_name_and_stages(file, sides.holds_secrets))
        .collect();
    apply_attributes(git, objects, sides.a, &asked, &mut kinds)?;
    let texts = read_texts(git, objects, sides.a, &asked, &mut kinds)?;
    let changes = line_changes(git, objects, sides.a, &asked, &kinds)?;

    let spoken: Vec<&Asked<'_>> = asked
        .iter()
        .zip(&kinds)
        .filter(|(_, kind)| **kind != ConflictFileKind::Hidden)
        .map(|(file, _)| file)
        .collect();
    let commits_a = commits(git, sides.a, sides.b, &spoken)?;
    let commits_b = commits(git, sides.b, sides.a, &spoken)?;

    let files = asked.iter().zip(kinds).enumerate();
    Ok(files
        .map(|(index, (file, mut kind))| {
            let (mut places, mut more_places) = (Vec::new(), Vec::new());
            if kind == ConflictFileKind::Text {
                let text = |entry: &Option<Entry>| {
                    entry
                        .as_ref()
                        .and_then(|entry| texts.get(&entry.blob))
                        .map_or(&[][..], Vec::as_slice)
                };
                let of_side =
                    |side: usize| changes.get(&(side, index)).map_or(&[][..], Vec::as_slice);
                (places, more_places) = hunks(
                    text(&file.stages.before),
                    text(&file.stages.a),
                    text(&file.stages.b),
                    of_side(0),
                    of_side(1),
                );
                if places.is_empty() {
                    // The lines agree, so the two sides differ in something else, such as a mode.
                    kind = ConflictFileKind::Binary;
                }
            }
            let of_file = |found: &HashMap<Vec<u8>, Vec<ConflictCommit>>| {
                let mut all = found.get(file.path).cloned().unwrap_or_default();
                if all.is_empty() {
                    all = file
                        .old_name
                        .and_then(|name| found.get(name).cloned())
                        .unwrap_or_default();
                }
                all
            };
            let is_hidden = kind == ConflictFileKind::Hidden;
            NamedFile {
                path: file.path.clone(),
                shown: ConflictFile {
                    path: String::from_utf8_lossy(file.path).into_owned(),
                    kind,
                    hunks: places,
                    more_places,
                    commits_a: if is_hidden {
                        vec![]
                    } else {
                        of_file(&commits_a)
                    },
                    commits_b: if is_hidden {
                        vec![]
                    } else {
                        of_file(&commits_b)
                    },
                },
            }
        })
        .collect())
}

/// The file one side deleted whose text before is the one Git merged under `path`.
fn old_name<'a>(path: &[u8], stages: &Stages, sides: &Sides<'a>) -> Option<&'a Vec<u8>> {
    let before = &stages.before.as_ref()?.blob;
    let (a, b) = (sides.changes_a, sides.changes_b);
    if a.contains_key(path) == b.contains_key(path) {
        return None;
    }
    a.iter()
        .chain(b)
        .find(|(_, change)| change.deleted && change.before == *before)
        .map(|(name, _)| name)
}

fn kind_by_name_and_stages(
    file: &Asked<'_>,
    holds_secrets: &(dyn Fn(&str) -> bool + Sync),
) -> ConflictFileKind {
    let names_a_secret = |path: &Vec<u8>| holds_secrets(&String::from_utf8_lossy(path));
    if names_a_secret(file.path) || file.old_name.is_some_and(names_a_secret) {
        return ConflictFileKind::Hidden;
    }
    let is_plain = |entry: &Entry| entry.mode.starts_with("100");
    match (&file.stages.before, &file.stages.a, &file.stages.b) {
        (_, Some(a), Some(b)) if is_plain(a) && is_plain(b) => ConflictFileKind::Text,
        (Some(_), None, Some(_)) => ConflictFileKind::DeletedByA,
        (Some(_), Some(_), None) => ConflictFileKind::DeletedByB,
        _ => ConflictFileKind::Binary,
    }
}

fn joined(lines: impl Iterator<Item = Vec<u8>>, end: u8) -> Vec<u8> {
    lines
        .flat_map(|mut line| {
            line.push(end);
            line
        })
        .collect()
}

fn succeeded(output: GitOutput) -> Result<Vec<u8>, NoAnswer> {
    output.success().then_some(output.stdout).ok_or(NoAnswer)
}

/// Marks the files whose `merge` attribute in `head` names a program the config defines, or says
/// they are binary.
fn apply_attributes(
    git: &Git,
    objects: &TrialObjects,
    head: &CommitId,
    asked: &[Asked<'_>],
    kinds: &mut [ConflictFileKind],
) -> Result<(), NoAnswer> {
    let is_text = |kind: &ConflictFileKind| *kind == ConflictFileKind::Text;
    if !kinds.iter().any(is_text) {
        return Ok(());
    }
    let paths = joined(asked.iter().map(|file| file.path.clone()), 0);
    let answer = objects.run(
        git,
        head,
        &["check-attr", "-z", "--stdin", "merge"],
        Some(&paths),
    )?;
    let answer = succeeded(answer)?;
    let drivers = objects.merge_drivers();
    // `<path>`, `merge`, `<value>` per file, each ended by a NUL, in the order asked.
    let values = answer.split(|byte| *byte == 0).skip(2).step_by(3);
    for (kind, value) in kinds.iter_mut().zip(values) {
        if !is_text(kind) {
            continue;
        }
        let value = String::from_utf8_lossy(value);
        let name = match value.as_ref() {
            "unspecified" => drivers.for_unnamed.as_deref(),
            "set" => None,
            "unset" => Some("binary"),
            name => Some(name),
        };
        *kind = match name {
            Some(name) if drivers.named.contains(name) => ConflictFileKind::OwnProgram,
            Some("binary") => ConflictFileKind::Binary,
            _ => ConflictFileKind::Text,
        };
    }
    Ok(())
}

/// The merge programs the config defines, and the one it gives files without the attribute.
#[derive(Debug, Default)]
pub(crate) struct MergeDrivers {
    named: BTreeSet<String>,
    for_unnamed: Option<String>,
}

impl MergeDrivers {
    pub(crate) fn read(git: &Git) -> Result<Self, NoAnswer> {
        let keys = "^merge\\.(default|.*\\.driver)$";
        let output = git.run(&["config", "-z", "--includes", "--get-regexp", keys], None)?;
        let mut drivers = Self::default();
        // Exits 1 when no key matches. `<key>\n<value>` per setting, each ended by a NUL.
        for setting in output.stdout_text().split('\0') {
            let (key, value) = setting.split_once('\n').unwrap_or((setting, ""));
            if key == "merge.default" {
                drivers.for_unnamed = Some(value.to_string());
            } else if let Some(name) = key
                .strip_prefix("merge.")
                .and_then(|rest| rest.strip_suffix(".driver"))
            {
                drivers.named.insert(name.to_string());
            }
        }
        Ok(drivers)
    }
}

/// The three texts of every file shown by line; a file with a NUL in one becomes binary.
fn read_texts(
    git: &Git,
    objects: &TrialObjects,
    head: &CommitId,
    asked: &[Asked<'_>],
    kinds: &mut [ConflictFileKind],
) -> Result<Texts, NoAnswer> {
    let blobs_of = |file: &Asked<'_>| {
        let Stages { before, a, b } = file.stages;
        [before, a, b]
            .into_iter()
            .flatten()
            .map(|entry| entry.blob.clone())
            .collect::<Vec<_>>()
    };
    let wanted: BTreeSet<String> = asked
        .iter()
        .zip(kinds.iter())
        .filter(|(_, kind)| **kind == ConflictFileKind::Text)
        .flat_map(|(file, _)| blobs_of(file))
        .collect();
    if wanted.is_empty() {
        return Ok(Texts::new());
    }
    let input = joined(wanted.iter().map(|blob| blob.clone().into_bytes()), b'\n');
    let output = objects.run(git, head, &["cat-file", "--batch"], Some(&input))?;
    let texts = parse_texts(&succeeded(output)?).ok_or(NoAnswer)?;
    for (file, kind) in asked.iter().zip(kinds.iter_mut()) {
        let is_binary = |blob: &String| {
            texts
                .get(blob)
                .is_some_and(|text| text.iter().take(BINARY_PROBE).any(|byte| *byte == 0))
        };
        if *kind == ConflictFileKind::Text && blobs_of(file).iter().any(is_binary) {
            *kind = ConflictFileKind::Binary;
        }
    }
    Ok(texts)
}

/// `<blob> blob <size>\n<bytes>\n` per text.
fn parse_texts(mut rest: &[u8]) -> Option<Texts> {
    let mut texts = Texts::new();
    while !rest.is_empty() {
        let end = rest.iter().position(|byte| *byte == b'\n')?;
        let header = String::from_utf8_lossy(rest.get(..end)?).into_owned();
        let mut words = header.split(' ');
        let (blob, _, size) = (words.next()?, words.next()?, words.next()?);
        let start = end + 1;
        let stop = start + size.parse::<usize>().ok()?;
        texts.insert(blob.to_string(), rest.get(start..stop)?.to_vec());
        rest = rest.get(stop + 1..)?;
    }
    Some(texts)
}

/// Git's line diff from the text before both to each side, by side (0 is A) and file. The files
/// are put in three trees under their numbers, so one run compares them all and a rename is
/// no matter. The diff is the one Git's merge uses: histogram, no moved indents.
fn line_changes(
    git: &Git,
    objects: &TrialObjects,
    head: &CommitId,
    asked: &[Asked<'_>],
    kinds: &[ConflictFileKind],
) -> Result<HashMap<(usize, usize), Vec<Change>>, NoAnswer> {
    let shown = || {
        asked
            .iter()
            .zip(kinds)
            .enumerate()
            .filter(|(_, (_, kind))| **kind == ConflictFileKind::Text)
            .map(|(index, (file, _))| (index, file.stages))
    };
    if shown().next().is_none() {
        return Ok(HashMap::new());
    }
    let tree = |entry_of: fn(&Stages) -> &Option<Entry>| {
        shown()
            .filter_map(|(index, stages)| {
                let entry = entry_of(stages).as_ref()?;
                Some(format!("100644 blob {}\t{index}\n", entry.blob))
            })
            .collect::<String>()
    };
    let trees = [
        tree(|stages| &stages.before),
        tree(|stages| &stages.a),
        tree(|stages| &stages.b),
    ];
    // An empty line ends each tree.
    let input = trees.map(|tree| format!("{tree}\n")).concat();
    let made = objects.run(git, head, &["mktree", "--batch"], Some(input.as_bytes()))?;
    let made = String::from_utf8_lossy(&succeeded(made)?).into_owned();
    let mut made = made.lines();
    let (Some(before), Some(a), Some(b)) = (made.next(), made.next(), made.next()) else {
        return Err(NoAnswer);
    };
    let pairs = [format!("{before} {a}"), format!("{before} {b}")];
    let output = objects.run(
        git,
        head,
        &[
            "diff-tree",
            "--stdin",
            "-p",
            "-U0",
            "--inter-hunk-context=0",
            "--text",
            "--histogram",
            "--no-indent-heuristic",
            "--no-renames",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--src-prefix=a/",
            "--dst-prefix=b/",
        ],
        Some(format!("{}\n", pairs.join("\n")).as_bytes()),
    )?;
    Ok(parse_changes(&succeeded(output)?, &pairs))
}

fn parse_changes(printed: &[u8], pairs: &[String; 2]) -> HashMap<(usize, usize), Vec<Change>> {
    let mut changes: HashMap<(usize, usize), Vec<Change>> = HashMap::new();
    let (mut side, mut file) = (0, None);
    for line in printed.split(|byte| *byte == b'\n') {
        // A line of a file starts with `+`, `-` or `\`, so none is taken for a header.
        if !matches!(
            line.first(),
            Some(b'@' | b'd' | b'0'..=b'9' | b'a'..=b'c' | b'e' | b'f')
        ) {
            continue;
        }
        let line = String::from_utf8_lossy(line);
        if let Some(index) = pairs.iter().position(|pair| *pair == line) {
            (side, file) = (index, None);
        } else if let Some(names) = line.strip_prefix("diff --git a/") {
            file = names.split(' ').next().and_then(|name| name.parse().ok());
        } else if let (Some(change), Some(file)) = (Change::from_header(&line), file) {
            changes.entry((side, file)).or_default().push(change);
        }
    }
    changes
}

/// The newest commits `tip` has and `other` lacks that changed each file, by path. Merges are left
/// out: their subject says what they joined, not why a line changed.
fn commits(
    git: &Git,
    tip: &CommitId,
    other: &CommitId,
    files: &[&Asked<'_>],
) -> Result<HashMap<Vec<u8>, Vec<ConflictCommit>>, NoAnswer> {
    let names: Vec<Vec<u8>> = files
        .iter()
        .flat_map(|file| [Some(file.path), file.old_name])
        .flatten()
        // One path a line; Git has no other way to take bytes that are no text.
        .filter(|name| !name.contains(&b'\n'))
        .cloned()
        .collect();
    if names.is_empty() {
        return Ok(HashMap::new());
    }
    let input = [b"--\n".to_vec(), joined(names.into_iter(), b'\n')].concat();
    let range = format!("{}..{}", other.as_str(), tip.as_str());
    let output = git.run(
        &[
            "log",
            "--stdin",
            "-z",
            "--no-merges",
            "--full-history",
            "--name-only",
            "--no-renames",
            "--format=%x00%x00%h%x00%s",
            &range,
        ],
        Some(&input),
    )?;
    Ok(parse_commits(&succeeded(output)?))
}

/// Two NULs, `<hash>`, `<subject>`, then a line break and the paths, each ended by a NUL.
fn parse_commits(printed: &[u8]) -> HashMap<Vec<u8>, Vec<ConflictCommit>> {
    let mut found: HashMap<Vec<u8>, Vec<ConflictCommit>> = HashMap::new();
    let mut fields = printed.split(|byte| *byte == 0).peekable();
    while let Some(field) = fields.next() {
        if field.is_empty() {
            continue;
        }
        let subject = String::from_utf8_lossy(fields.next().unwrap_or_default());
        let commit = ConflictCommit {
            hash: String::from_utf8_lossy(field).into_owned(),
            subject: cut(&subject, CHARS_PER_SUBJECT),
        };
        let mut is_first = true;
        while let Some(path) = fields.next_if(|path| !path.is_empty()) {
            let path = match path {
                [b'\n', name @ ..] if is_first => name,
                path => path,
            };
            is_first = false;
            let commits = found.entry(path.to_vec()).or_default();
            if commits.len() < COMMITS_PER_SIDE {
                commits.push(commit.clone());
            }
        }
    }
    found
}
