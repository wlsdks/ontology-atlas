#![allow(
    dead_code,
    reason = "each test file that shares this module uses a different part of it"
)]
#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a helper outside a test fails the test that called it"
)]

pub mod walk;

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use vault_index::{Searcher, canonical_vault_root, index_dir};

/// Every test in this binary shares one index root; each vault gets its own folder under it. The
/// root is made with the first live vault and removed with the last, so a run leaves no folder
/// behind whether each test has a process of its own (nextest) or all share one (`cargo test`).
/// Its name is drawn once and the environment variable set once, before any vault reads it.
fn index_root() -> &'static Path {
    static ROOT: OnceLock<PathBuf> = OnceLock::new();
    ROOT.get_or_init(|| {
        let root = tempfile::Builder::new()
            .prefix("vault-index-tests-")
            .tempdir()
            .unwrap()
            .keep();
        // SAFETY: tests run on several threads, so this relies on who reads the environment
        // meanwhile. The index (and SQLite, the only C code here that reads the environment)
        // is reached only through a `TempVault`, whose constructor waits on this `OnceLock`
        // until the write returns. std's own reads (the temporary folder, a spawned process)
        // take the lock `set_var` takes. The crate takes the folder from the environment, so
        // there is no parameter to pass it through instead.
        unsafe { std::env::set_var(vault_index::INDEX_DIR_OVERRIDE_ENV, &root) };
        root
    })
}

/// How many vaults use the index root now.
static LIVE_VAULTS: Mutex<usize> = Mutex::new(0);

fn hold_index_root() {
    let root = index_root();
    let mut live = LIVE_VAULTS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    std::fs::create_dir_all(root).unwrap();
    *live += 1;
}

fn release_index_root() {
    let mut live = LIVE_VAULTS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    *live -= 1;
    if *live == 0 {
        let _ = std::fs::remove_dir_all(index_root());
    }
}

pub struct TempVault {
    pub root: PathBuf,
    /// The folder `new` made; `at` is handed a path its caller owns.
    _folder: Option<tempfile::TempDir>,
}

impl TempVault {
    pub fn new(name: &str) -> Self {
        hold_index_root();
        let folder = tempfile::Builder::new()
            .prefix(&format!("vault-index-{name}-"))
            .tempdir()
            .unwrap();
        Self {
            root: canonical_vault_root(folder.path()).unwrap(),
            _folder: Some(folder),
        }
    }

    pub fn at(dir: &PathBuf) -> Self {
        hold_index_root();
        let _ = std::fs::remove_dir_all(dir);
        std::fs::create_dir_all(dir).unwrap();
        Self {
            root: canonical_vault_root(dir).unwrap(),
            _folder: None,
        }
    }

    pub fn files(&self) -> Vec<String> {
        walk::markdown_files(&self.root)
    }

    pub fn index_file(&self) -> PathBuf {
        index_dir(&self.root).unwrap().join("search.sqlite")
    }
}

impl Drop for TempVault {
    fn drop(&mut self) {
        let _ = vault_index::delete(Some(&self.root));
        let _ = std::fs::remove_dir_all(&self.root);
        release_index_root();
    }
}

const EN: &[&str] = &[
    "vault",
    "graph",
    "meaning",
    "evidence",
    "review",
    "relation",
    "boundary",
    "capability",
    "agent",
    "session",
    "index",
    "render",
    "canvas",
    "release",
    "frontmatter",
    "markdown",
    "snapshot",
    "search",
    "tokenizer",
    "latency",
    "freshness",
    "watcher",
    "cache",
    "schema",
];
const KO: &[&str] = &[
    "지도",
    "문서",
    "검색",
    "관계",
    "근거",
    "경계",
    "기능",
    "요소",
    "영역",
    "세션",
    "색인",
    "분석",
    "온톨로지",
    "마크다운",
    "프런트매터",
    "에이전트",
    "스냅샷",
    "캔버스",
    "일관성",
    "감시자",
];
const JOSA: &[&str] = &[
    "", "은", "는", "이", "가", "을", "를", "의", "에", "에서", "으로", "와", "도",
];
const MIX: &[&str] = &[
    "MCP서버",
    "vault폴더",
    "Git기록",
    "SQLite색인",
    "Tauri앱",
    "slug이름",
];

pub struct Lcg(u64);

impl Lcg {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }
    pub fn next(&mut self) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        self.0 >> 33
    }
    pub fn pick<'a>(&mut self, list: &[&'a str]) -> &'a str {
        list[self.below(list.len())]
    }
    pub fn below(&mut self, count: usize) -> usize {
        usize::try_from(self.next()).unwrap() % count
    }
    /// From nothing up to `whole`, in thousandths.
    pub fn part_of(&mut self, whole: Duration) -> Duration {
        whole * u32::try_from(self.next() % 1000).unwrap() / 1000
    }
}

/// One generated page: a third English, a third Korean with particles attached, a third mixed,
/// with rare terms (one inside a compound) on a few pages.
pub fn page_text(i: usize, rng: &mut Lcg) -> String {
    let mut words = Vec::new();
    for _ in 0..(40 + rng.next() % 60) {
        let word = match (i % 3, rng.next() % 10) {
            (1, 0) => format!("{}{}{}", rng.pick(KO), rng.pick(KO), rng.pick(JOSA)),
            (1, _) | (2, 6..=9) => format!("{}{}", rng.pick(KO), rng.pick(JOSA)),
            (0, _) | (2, 0..=3) => rng.pick(EN).to_string(),
            _ => format!("{}{}", rng.pick(MIX), rng.pick(JOSA)),
        };
        words.push(word);
    }
    let rare = match i % 97 {
        0 => " 지식그래프엔진의 결과를 남긴다.",
        1 => " The zettelkasten note links here.",
        2 => " 양자얽힘을 다시 확인한다.",
        _ => "",
    };
    format!(
        "---\ntitle: Page {i}\ntags: [t{}]\n---\n\n# Page {i}\n\n{}.{rare}\n",
        i % 7,
        words.join(" ")
    )
}

pub fn write_corpus(root: &Path, count: usize, seed: u64) -> Vec<String> {
    let mut rng = Lcg::new(seed);
    for folder in ["wiki", "notes"] {
        std::fs::create_dir_all(root.join(folder)).unwrap();
    }
    (0..count)
        .map(|i| {
            let relative = format!("{}/page-{i}.md", if i % 2 == 0 { "wiki" } else { "notes" });
            std::fs::write(root.join(&relative), page_text(i, &mut rng)).unwrap();
            relative
        })
        .collect()
}

fn is_hangul(c: char) -> bool {
    matches!(c as u32, 0xAC00..=0xD7A3)
}

/// What the files hold now, read once however many words are looked for in it.
pub struct FilesNow<'a>(Vec<(&'a String, String)>);

impl<'a> FilesNow<'a> {
    pub fn read(root: &Path, files: &'a [String]) -> Self {
        let read = |file: &'a String| {
            let text = std::fs::read_to_string(root.join(file)).unwrap_or_default();
            (file, text.to_lowercase())
        };
        Self(files.iter().map(read).collect())
    }

    /// What a reader expects: a Hangul term anywhere as a substring, because particles attach to
    /// nouns; any other term as a whole word. Every term of a query must match.
    pub fn truth(&self, query: &str) -> BTreeSet<String> {
        let terms: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
        self.0
            .iter()
            .filter(|(_, text)| terms.iter().all(|term| term_matches(text, term)))
            .map(|(file, _)| (*file).clone())
            .collect()
    }
}

fn term_matches(text: &str, term: &str) -> bool {
    if term.chars().any(is_hangul) {
        return mixed_term_matches(text, term);
    }
    whole_word(text, term)
}

/// A Latin word joined to Hangul, as in `MCP` plus a Korean noun: the Latin part must start a
/// word and the Hangul part may run on.
fn mixed_term_matches(text: &str, term: &str) -> bool {
    let starts_ascii = term
        .chars()
        .next()
        .is_some_and(|c| c.is_ascii_alphanumeric());
    let mut from = 0;
    while let Some(at) = text[from..].find(term) {
        let start = from + at;
        let left_ok = !starts_ascii || !text[..start].chars().next_back().is_some_and(joins_a_word);
        if left_ok {
            return true;
        }
        from = start + term.len();
    }
    false
}

/// A neighbour that continues a word; Hangul next to a Latin word starts a new one.
fn joins_a_word(c: char) -> bool {
    c.is_alphanumeric() && !is_hangul(c)
}

fn whole_word(text: &str, word: &str) -> bool {
    let mut from = 0;
    while let Some(at) = text[from..].find(word) {
        let start = from + at;
        let end = start + word.len();
        let left = text[..start].chars().next_back().is_some_and(joins_a_word);
        let right = text[end..].chars().next().is_some_and(joins_a_word);
        if !left && !right {
            return true;
        }
        from = end;
    }
    false
}

pub fn found(root: &Path, query: &str) -> BTreeSet<String> {
    let searcher = Searcher::open(root).unwrap().expect("an index exists");
    searcher
        .search(query, 100_000)
        .unwrap()
        .hits
        .into_iter()
        .map(|hit| hit.path)
        .collect()
}

pub const PROBE_QUERIES: &[&str] = &[
    "지도",
    "온톨로지",
    "vault",
    "MCP서버",
    "SQLite 색인",
    "그래프엔진",
];

/// The index passes SQLite's checks, every row's stamp equals its file's, every listed file has a
/// row, and searches return exactly what the files contain.
pub fn assert_consistent(vault: &TempVault, files: &[String]) {
    let conn = rusqlite::Connection::open(vault.index_file()).unwrap();
    let verdict: String = conn
        .query_row("PRAGMA quick_check", [], |row| row.get(0))
        .unwrap();
    assert_eq!(verdict, "ok");
    conn.execute("INSERT INTO terms(terms) VALUES ('integrity-check')", [])
        .unwrap();
    let mut statement = conn
        .prepare("SELECT path, mtime_ns, size FROM files")
        .unwrap();
    let rows: Vec<(String, i64, i64)> = statement
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(rows.len(), files.len(), "one row per file");
    for (path, mtime_ns, size) in rows {
        let stamp = vault_index::Stamp::of_regular_file(&vault.root.join(&path)).unwrap();
        assert_eq!((stamp.mtime_ns, stamp.size), (mtime_ns, size), "{path}");
    }
    let now = FilesNow::read(&vault.root, files);
    for query in PROBE_QUERIES {
        assert_eq!(found(&vault.root, query), now.truth(query), "{query}");
    }
}
