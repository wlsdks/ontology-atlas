//! What is asked of Git in one worktree. None of it changes the repository.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Duration;

use hardened_git::{
    GitInvocation, GitOutput, KeptIndexes, StatusRow, each_at_once, head_moves, run_git,
    working_tree_by_a_kept_index,
};

use crate::files::{FileKind, MOST_OF_A_FILE, Stands};
use crate::homes::Homes;

const EACH_RUN: Duration = Duration::from_secs(20);
const MOST_NAMES: usize = 64 * 1024 * 1024;
/// Bytes of files that one run hands over.
const BYTES_AT_ONCE: u64 = 32 * 1024 * 1024;
/// Names of one run stand in its arguments, which Windows bounds.
const NAMES_AT_ONCE: usize = 100;

pub(crate) struct Git<'a> {
    pub(crate) top: &'a Path,
    pub(crate) environment: Vec<(OsString, OsString)>,
    pub(crate) kept: Option<&'a KeptIndexes>,
}

/// Where a worktree stands, with the files that differ from its commit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Differs {
    /// `None` before the first commit.
    pub(crate) head: Option<String>,
    pub(crate) branch: Option<String>,
    pub(crate) names: BTreeSet<String>,
    /// Repositories of their own in it, each with a slash at its end. What changes in them does not show.
    pub(crate) others: BTreeSet<String>,
    /// Those that a commit made now would write otherwise than they stand on the disk.
    pub(crate) staged_apart: BTreeSet<String>,
}

/// What stands in the folder and no status shows.
pub(crate) struct Hidden {
    /// A folder that is ignored whole is one name with a slash at its end.
    pub(crate) ignored: BTreeSet<String>,
    /// Files of the commit that may not stand as it has them.
    pub(crate) overlooked: BTreeSet<String>,
    pub(crate) homes: Homes,
}

/// A file of a commit.
pub(crate) struct NamedObject {
    pub(crate) name: String,
    pub(crate) object: String,
    pub(crate) size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Entry {
    kind: FileKind,
    object: String,
    size: u64,
}

/// Beside `filter`, what has Git write other bytes than it holds, whatever the settings say.
const CHANGES_THE_ENDS: [&str; 4] = ["eol", "ident", "working-tree-encoding", "crlf"];

#[derive(Default)]
struct OnTheWay {
    /// They pass through a program, as `git lfs` has it. It is not started here, so nobody can tell what
    /// stood on the disk.
    filtered: BTreeSet<String>,
    /// They may have other bytes on the disk.
    changed: BTreeSet<String>,
}

#[derive(Debug)]
pub(crate) struct NoAnswer;

pub(crate) type Answer<T> = Result<T, NoAnswer>;

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

fn fields(printed: &[u8]) -> impl Iterator<Item = String> {
    let fields = printed.split(|byte| *byte == 0);
    fields.filter(|field| !field.is_empty()).map(text)
}

impl Git<'_> {
    fn ended(&self, args: &[&str], stdin: Option<&[u8]>, most: usize) -> Answer<GitOutput> {
        let args: Vec<String> = args.iter().map(|arg| (*arg).to_owned()).collect();
        let mut invocation = GitInvocation::new(self.top, &args);
        invocation.max_output = most;
        invocation.timeout = EACH_RUN;
        invocation.stdin = stdin;
        invocation.kept = self.kept;
        invocation.environment = Some(self.environment.clone());
        run_git(invocation).map_err(|_| NoAnswer)
    }

    fn printed(&self, args: &[&str], stdin: Option<&[u8]>) -> Answer<Vec<u8>> {
        let ended = self.ended(args, stdin, MOST_NAMES)?;
        ended.success().then_some(ended.stdout).ok_or(NoAnswer)
    }

    pub(crate) fn differs(&self) -> Answer<Differs> {
        let environment = self.environment.clone();
        let tree = working_tree_by_a_kept_index(self.top, environment, self.kept, EACH_RUN);
        let tree = tree.map_err(|_| NoAnswer)?;
        // One staged as gone that stands on the disk has two rows.
        let untracked = tree.rows.iter().filter(|row| row.index == '?');
        let untracked: BTreeSet<&str> = untracked.map(|row| row.path.as_str()).collect();
        let is_apart = |row: &&StatusRow| {
            row.staged && (row.unstaged || untracked.contains(row.path.as_str()))
        };
        let staged_apart = tree.rows.iter().filter(is_apart);
        let staged_apart = staged_apart.map(|row| row.path.clone()).collect();
        let names = tree.rows.into_iter().map(|row| row.path);
        let (others, names) = names.partition(|name| name.ends_with('/'));
        Ok(Differs {
            head: tree.head.commit().map(|commit| commit.as_str().to_owned()),
            branch: tree.head.branch().map(str::to_owned),
            names,
            others,
            staged_apart,
        })
    }

    /// All are asked for at the same time, as an agent waits.
    pub(crate) fn shown_and_hidden(&self) -> Answer<(Differs, Hidden)> {
        std::thread::scope(|all| {
            let ignored = all.spawn(|| self.ignored());
            let overlooked = all.spawn(|| self.overlooked());
            let homes = all.spawn(|| self.homes());
            let differs = self.differs();
            let hidden = Hidden {
                ignored: ignored.join().map_err(|_| NoAnswer)??,
                overlooked: overlooked.join().map_err(|_| NoAnswer)??,
                homes: homes.join().map_err(|_| NoAnswer)??,
            };
            Ok((differs?, hidden))
        })
    }

    pub(crate) fn homes(&self) -> Answer<Homes> {
        let asked = [
            "for-each-ref",
            "--format=%(objectname) %(refname)",
            "refs/heads",
        ];
        let printed = self.printed(&asked, None)?;
        let printed = String::from_utf8_lossy(&printed);
        let branches = printed.lines().filter_map(|row| row.split_once(' '));
        Ok(Homes {
            stashes: self.stashes()?,
            branches: branches
                .map(|(tip, name)| (name.to_owned(), tip.to_owned()))
                .collect(),
        })
    }

    /// Those of `commits` that no branch of this computer leads to, and what comes before them. What a tag, a
    /// branch of a remote or a stash holds would go with that, and nobody would hear of it.
    pub(crate) fn led_to_by_none(&self, commits: &[&str]) -> Answer<BTreeSet<String>> {
        let asked = [
            "rev-list",
            "--ignore-missing",
            "--stdin",
            "--not",
            "--branches",
        ];
        let printed = self.printed(&asked, Some(commits.join("\n").as_bytes()))?;
        let printed = String::from_utf8_lossy(&printed);
        Ok(printed.lines().map(str::to_owned).collect())
    }

    /// The files that differ on the way to `tip` from where it left what is checked out.
    pub(crate) fn files_of_branch(&self, tip: &str) -> Answer<BTreeSet<String>> {
        let base = self.ended(&["merge-base", tip, "HEAD"], None, MOST_NAMES)?;
        if base.success() {
            let base = text(&base.stdout);
            // Checked out without a branch it differs in nothing, and may have been fetched from before.
            return match base.trim() {
                base if base == tip => Err(NoAnswer),
                base => self.between(base, tip),
            };
        }
        let files = self.files_of(tip)?.into_iter();
        Ok(files.map(|file| file.name).collect())
    }

    fn stashes(&self) -> Answer<BTreeSet<String>> {
        let has_one = ["rev-parse", "--verify", "--quiet", "refs/stash"];
        if !self.ended(&has_one, None, MOST_NAMES)?.success() {
            return Ok(BTreeSet::new());
        }
        let asked = ["log", "--walk-reflogs", "--format=%H", "refs/stash", "--"];
        let printed = self.printed(&asked, None)?;
        let printed = String::from_utf8_lossy(&printed);
        Ok(printed.lines().map(str::to_owned).collect())
    }

    /// The files that a stash changed or took along.
    pub(crate) fn files_of_stash(&self, stash: &str) -> Answer<BTreeSet<String>> {
        let mut files = self.between(&format!("{stash}^1"), stash)?;
        let untracked = format!("{stash}^3");
        // Most have none.
        let has_untracked = ["rev-parse", "--verify", "--quiet", &untracked];
        if self.ended(&has_untracked, None, MOST_NAMES)?.success() {
            let listed = ["ls-tree", "-r", "-z", "--name-only", &untracked];
            files.extend(fields(&self.printed(&listed, None)?));
        }
        Ok(files)
    }

    /// The files of which Git was told to look past every change, as by `--skip-worktree`.
    fn overlooked(&self) -> Answer<BTreeSet<String>> {
        let rows = self.printed(&["ls-files", "-v", "-z"], None)?;
        let rows = rows.split(|byte| *byte == 0);
        let is_told = |row: &&[u8]| {
            row.first()
                .is_some_and(|sign| *sign == b'S' || sign.is_ascii_lowercase())
        };
        let names = rows.filter(is_told).filter_map(|row| row.get(2..));
        Ok(names.map(text).collect())
    }

    /// What Git ignores here. A folder that is ignored whole is one name with a slash at its end.
    pub(crate) fn ignored(&self) -> Answer<BTreeSet<String>> {
        let asked = [
            "ls-files",
            "-z",
            "--others",
            "--ignored",
            "--exclude-standard",
            "--directory",
        ];
        Ok(fields(&self.printed(&asked, None)?).collect())
    }

    /// Every file of a commit.
    pub(crate) fn files_of(&self, commit: &str) -> Answer<Vec<NamedObject>> {
        let asked = ["ls-tree", "-r", "-l", "-z", "--full-tree", commit];
        let mut files = Vec::new();
        for row in fields(&self.printed(&asked, None)?) {
            let (facts, name) = row.split_once('\t').ok_or(NoAnswer)?;
            let facts: Vec<&str> = facts.split_ascii_whitespace().collect();
            if let [_, "blob", object, size] = facts.as_slice() {
                files.push(NamedObject {
                    name: name.to_owned(),
                    object: (*object).to_owned(),
                    size: size.parse().map_err(|_| NoAnswer)?,
                });
            }
        }
        Ok(files)
    }

    /// What each object holds, in the order asked for.
    pub(crate) fn objects(&self, objects: &[String]) -> Answer<Vec<Vec<u8>>> {
        if objects.is_empty() {
            return Ok(Vec::new());
        }
        let asked = objects.join("\n") + "\n";
        let most = usize::try_from(BYTES_AT_ONCE * 2).unwrap_or(usize::MAX) + objects.len() * 100;
        let ended = self.ended(&["cat-file", "--batch"], Some(asked.as_bytes()), most)?;
        if !ended.success() {
            return Err(NoAnswer);
        }
        let mut rest = ended.stdout.as_slice();
        let mut texts = Vec::with_capacity(objects.len());
        for _ in objects {
            // `<object> <type> <size>`, a line feed, the bytes and another line feed.
            let end = rest.iter().position(|byte| *byte == b'\n');
            let (facts, held) = rest
                .split_at_checked(end.ok_or(NoAnswer)?)
                .ok_or(NoAnswer)?;
            let size = text(facts)
                .rsplit(' ')
                .next()
                .and_then(|size| size.parse().ok());
            let bytes = held.get(1..).ok_or(NoAnswer)?;
            let (one, after) = bytes
                .split_at_checked(size.ok_or(NoAnswer)?)
                .ok_or(NoAnswer)?;
            texts.push(one.to_vec());
            rest = after.get(1..).ok_or(NoAnswer)?;
        }
        Ok(texts)
    }

    /// The names whose files are not the same in the two commits.
    pub(crate) fn between(&self, one: &str, other: &str) -> Answer<BTreeSet<String>> {
        let asked = [
            "diff-tree",
            "-r",
            "-z",
            "--name-only",
            "--no-renames",
            one,
            other,
        ];
        Ok(fields(&self.printed(&asked, None)?).collect())
    }

    /// Whether `now` has commits over `before` that were not made in this worktree since `began`, in seconds
    /// since 1970. Where Git keeps no log of `HEAD`, the time of a commit says it.
    pub(crate) fn brought_others(&self, before: &str, now: &str, began: i64) -> Answer<bool> {
        let moves = head_moves("HEAD", |asked| {
            let ended = self.ended(asked, None, MOST_NAMES)?;
            Ok(ended.success().then_some(ended.stdout))
        })?;
        let made = moves
            .iter()
            .filter(|row| row.is_made() && row.at >= began)
            .map(|row| row.commit.as_str());
        let made: HashSet<&str> = made.collect();
        let range = format!("{before}..{now}");
        let printed = text(&self.printed(&["log", "--format=%H %ct %P", &range], None)?);
        Ok(printed.lines().any(|line| {
            let mut words = line.split(' ');
            let commit = words.next().unwrap_or_default();
            if !moves.is_empty() {
                return !made.contains(commit);
            }
            let time = words.next().and_then(|time| time.parse::<i64>().ok());
            time.is_none_or(|time| time < began) || words.count() > 1
        }))
    }

    /// When each was made, in seconds since 1970. One that Git has no more is left out.
    pub(crate) fn made_at(&self, commits: &[&str]) -> Answer<BTreeMap<String, i64>> {
        let asked = [
            "log",
            "--no-walk=unsorted",
            "--ignore-missing",
            "--stdin",
            "--format=%H %ct",
        ];
        let printed = self.printed(&asked, Some(commits.join("\n").as_bytes()))?;
        let printed = String::from_utf8_lossy(&printed);
        let rows = printed.lines().map(|row| {
            let (commit, seconds) = row.split_once(' ').ok_or(NoAnswer)?;
            Ok((commit.to_owned(), seconds.parse().map_err(|_| NoAnswer)?))
        });
        rows.collect()
    }

    fn entries(&self, commit: &str, names: &[&str]) -> Answer<BTreeMap<String, Entry>> {
        let mut found = BTreeMap::new();
        for names in names.chunks(NAMES_AT_ONCE) {
            let mut asked = vec![
                "--literal-pathspecs",
                "ls-tree",
                "-l",
                "-z",
                "--full-tree",
                commit,
                "--",
            ];
            asked.extend(names);
            for row in fields(&self.printed(&asked, None)?) {
                let (facts, name) = row.split_once('\t').ok_or(NoAnswer)?;
                let facts: Vec<&str> = facts.split_ascii_whitespace().collect();
                let [mode, "blob", object, size] = facts.as_slice() else {
                    continue;
                };
                let kind = match *mode {
                    "120000" => FileKind::Link,
                    "100755" => FileKind::Executable,
                    _ => FileKind::Plain,
                };
                let entry = Entry {
                    kind,
                    object: (*object).to_owned(),
                    size: size.parse().map_err(|_| NoAnswer)?,
                };
                found.insert(name.to_owned(), entry);
            }
        }
        Ok(found)
    }

    /// Those of `names` that are files of the commit.
    pub(crate) fn names_of(&self, commit: &str, names: &[&str]) -> Answer<BTreeSet<String>> {
        Ok(self.entries(commit, names)?.into_keys().collect())
    }

    /// Which files Git writes otherwise than it holds them.
    fn on_the_way(&self, names: &[&str]) -> Answer<OnTheWay> {
        let given: Vec<u8> = names
            .iter()
            .flat_map(|name| name.bytes().chain([0]))
            .collect();
        let asked = [
            &["check-attr", "-z", "--stdin", "filter"][..],
            &CHANGES_THE_ENDS,
        ]
        .concat();
        let printed = self.printed(&asked, Some(&given))?;
        // It ends with a failure where the setting is not made.
        let set = |name: &str| -> Answer<String> {
            let ended = self.ended(&["config", "--get", name], None, MOST_NAMES)?;
            Ok(text(&ended.stdout).trim().to_ascii_lowercase())
        };
        let ends_change = cfg!(windows)
            || ["true", "yes", "on", "1"].contains(&set("core.autocrlf")?.as_str())
            || set("core.eol")? == "crlf";
        let mut way = OnTheWay::default();
        if ends_change {
            way.changed
                .extend(names.iter().map(|name| (*name).to_owned()));
        }
        let fields: Vec<String> = printed.split(|byte| *byte == 0).map(text).collect();
        for row in fields.as_chunks::<3>().0 {
            let [name, attribute, value] = row;
            match (attribute.as_str(), value.as_str()) {
                (_, "unspecified" | "unset") | ("eol", "lf") => {}
                ("filter", _) => {
                    way.filtered.insert(name.clone());
                }
                _ => {
                    way.changed.insert(name.clone());
                }
            }
        }
        Ok(way)
    }

    /// What each file was on the disk as `commit` was checked out. Past `most` bytes they are not read.
    pub(crate) fn as_checked_out(
        &self,
        commit: &str,
        names: &BTreeSet<&str>,
        most: &mut u64,
    ) -> Answer<BTreeMap<String, Stands>> {
        let names: Vec<&str> = names.iter().copied().collect();
        let mut found: BTreeMap<String, Stands> = names
            .iter()
            .map(|name| ((*name).to_owned(), Stands::NoFile))
            .collect();
        let entries = self.entries(commit, &names)?;
        if entries.is_empty() {
            return Ok(found);
        }
        let there: Vec<&str> = entries.keys().map(String::as_str).collect();
        let on_the_way = self.on_the_way(&there)?;
        let (mut as_kept, mut changed) = (Vec::new(), Vec::new());
        for (name, entry) in &entries {
            let kind = entry.kind;
            let is_too_much = entry.size > MOST_OF_A_FILE || entry.size > *most;
            if is_too_much || on_the_way.filtered.contains(name) {
                found.insert(name.clone(), Stands::NotRead { kind });
                continue;
            }
            *most -= entry.size;
            if kind == FileKind::Link || !on_the_way.changed.contains(name) {
                as_kept.push((name, entry));
            } else {
                changed.push((name, entry));
            }
        }
        let texts = each_at_once(4, &changed, |(name, entry)| self.on_the_disk(name, entry));
        for ((name, entry), bytes) in changed.into_iter().zip(texts) {
            let (kind, bytes) = (entry.kind, bytes?);
            found.insert(name.clone(), Stands::File { kind, bytes });
        }
        while !as_kept.is_empty() {
            let mut bytes = 0;
            let fits = |(_, entry): &&(&String, &Entry)| {
                bytes += entry.size;
                bytes <= BYTES_AT_ONCE
            };
            let many = as_kept.iter().take_while(fits).count().max(1);
            let at_once: Vec<_> = as_kept.drain(..many).collect();
            let objects: Vec<String> = at_once.iter().map(|(_, one)| one.object.clone()).collect();
            for ((name, entry), bytes) in at_once.into_iter().zip(self.objects(&objects)?) {
                let kind = entry.kind;
                found.insert(name.clone(), Stands::File { kind, bytes });
            }
        }
        Ok(found)
    }

    /// The bytes with the ends of lines that the disk has.
    fn on_the_disk(&self, name: &str, entry: &Entry) -> Answer<Vec<u8>> {
        let path = format!("--path={name}");
        let asked = ["cat-file", "--filters", &path, &entry.object];
        // Lines may grow by one byte each.
        let most = usize::try_from(2 * MOST_OF_A_FILE).unwrap_or(usize::MAX);
        let ended = self.ended(&asked, None, most)?;
        ended.success().then_some(ended.stdout).ok_or(NoAnswer)
    }

    /// The Git folder that every worktree of the repository shares, and the one of this worktree alone.
    pub(crate) fn folders(&self) -> Answer<(PathBuf, PathBuf)> {
        let asked = [
            "rev-parse",
            "--path-format=absolute",
            "--git-common-dir",
            "--git-dir",
        ];
        let printed = text(&self.printed(&asked, None)?);
        let mut lines = printed.lines().map(PathBuf::from);
        lines.next().zip(lines.next()).ok_or(NoAnswer)
    }
}
