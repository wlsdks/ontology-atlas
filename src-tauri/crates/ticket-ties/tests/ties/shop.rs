use std::cell::Cell;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, UNIX_EPOCH};

use ticket_ties::{Changed, NotRead, Progress, Tie, Ties, Watch, read};
use work_tickets::TicketStore;

pub struct Shop {
    pub root: tempfile::TempDir,
}

/// What a ticket's file says of its commits.
#[derive(Default, Clone, Copy)]
pub struct Commits<'a> {
    pub base: Option<&'a str>,
    pub commit: Option<&'a str>,
    pub landed: Option<&'a str>,
}

impl Shop {
    pub fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let shop = Self { root };
        std::fs::create_dir(shop.top()).unwrap();
        test_git_settings::repository(&shop.top(), &test_git_settings::TESTER);
        shop.commit("src/start.ts", "start");
        shop.git(&["branch", "-M", "main"]);
        shop
    }

    pub fn top(&self) -> PathBuf {
        self.root.path().join("shop")
    }

    pub fn cache(&self) -> PathBuf {
        self.root.path().join("cache")
    }

    pub fn store(&self) -> TicketStore {
        TicketStore::of(&self.top()).unwrap()
    }

    pub fn git(&self, args: &[&str]) -> String {
        git(&self.top(), args)
    }

    /// Writes the file, commits all there is, and answers with the commit.
    pub fn commit(&self, path: &str, text: &str) -> String {
        let file = self.top().join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
        self.git(&["add", "-A"]);
        self.git(&["commit", "-qm", path]);
        self.git(&["rev-parse", "HEAD"])
    }

    pub fn file_of(&self, number: u32) -> PathBuf {
        self.store().folder().join(format!("T-{number}.md"))
    }

    pub fn ticket(&self, number: u32, may_change: &[&str], commits: Commits<'_>) {
        self.writes_ticket(number, &text_of(number, may_change, commits));
    }

    /// Each write is a second later than the one before, and long ago: one of just now is read twice.
    pub fn writes_ticket(&self, number: u32, text: &str) {
        static SECONDS: AtomicU64 = AtomicU64::new(1_700_000_000);
        std::fs::create_dir_all(self.store().folder()).unwrap();
        let file = self.file_of(number);
        std::fs::write(&file, text).unwrap();
        let written = UNIX_EPOCH + Duration::from_secs(SECONDS.fetch_add(1, Ordering::Relaxed));
        let file = std::fs::File::options().write(true).open(file).unwrap();
        file.set_modified(written).unwrap();
    }

    pub fn ties(&self) -> Ties {
        let ties = self.watched(&|| false, &|_| {}).unwrap();
        assert!(ties.not_kept.is_none(), "{:?}", ties.not_kept);
        ties
    }

    /// The ties, and how many tickets were read for them.
    pub fn ties_and_reads(&self) -> (Ties, usize) {
        let reads = Cell::new(0);
        let count = |_| reads.set(reads.get() + 1);
        let ties = self.watched(&|| false, &count).unwrap();
        (ties, reads.get())
    }

    pub fn watched(
        &self,
        stop: &dyn Fn() -> bool,
        progress: &dyn Fn(Progress),
    ) -> Result<Ties, NotRead> {
        read(&self.store(), &self.cache(), &Watch { stop, progress })
    }

    /// The one file everything is kept in.
    pub fn kept_file(&self) -> PathBuf {
        let folder = self.cache().join("ticket-ties/5");
        let mut files = std::fs::read_dir(folder).unwrap();
        let file = files.next().unwrap().unwrap().path();
        assert!(files.next().is_none());
        file
    }
}

pub fn git(folder: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "git {args:?}: {said}");
    String::from_utf8(output.stdout).unwrap().trim().to_string()
}

pub fn text_of(number: u32, may_change: &[&str], commits: Commits<'_>) -> String {
    let mut text = format!(
        "---\nformat: ontology-atlas-ticket/v1\nnumber: {number}\n\
         id: 55613023-8ad3-461a-ae45-cc4ed55abdb1\nwritten_by: agent\n\
         written: 2026-12-29T14:57:44Z\nbegan: 2026-12-29T14:57:44Z\nagent: claude-code\n\
         branch: feat/work\nfolder: /work\n"
    );
    let named = [("base", commits.base), ("commit", commits.commit)];
    for (key, commit) in named {
        if let Some(commit) = commit {
            writeln!(text, "{key}: {commit}").unwrap();
        }
    }
    if let Some(landed) = commits.landed {
        writeln!(text, "landed: {landed}\nlanded_at: 2026-12-30T09:21:43Z").unwrap();
    }
    text.push_str("asked_is: my_summary\nmay_change:\n");
    for place in may_change {
        writeln!(text, "  - {place}").unwrap();
    }
    text.push_str("---\n# Work\n\nDo the work.\n");
    text
}

/// The names of the files a ticket changed, sorted.
pub fn files(ties: &Ties, tie: &Tie) -> Vec<String> {
    let Changed::Files(files) = &tie.changed else {
        panic!("{}: {:?}", tie.number, tie.changed);
    };
    let mut names: Vec<String> = files.iter().map(|id| ties.path(*id).to_string()).collect();
    names.sort_unstable();
    names
}
