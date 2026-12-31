//! A repository `shop` on `main` with one worktree, `till`, on the branch `till`.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

use tempfile::TempDir;
use work_tickets::{
    AskedIs, Begun, Checked, Close, Found, Met, NewLeft, NewTicket, Plan, Scope, SettledBy, Taker,
    Ticket, TicketNumber, TicketStore, WrittenBy,
};

pub struct Shop {
    _folder: TempDir,
    root: PathBuf,
}

impl Shop {
    pub fn new() -> Self {
        let folder = tempfile::tempdir().expect("a folder");
        let root = confined_files::real_path(folder.path()).expect("its real path");
        let shop = Self {
            _folder: folder,
            root,
        };
        test_git_settings::repository(&shop.main(), &test_git_settings::TESTER);
        commit(&shop.main(), "a", "1");
        shop.worktree("till");
        shop
    }

    pub fn main(&self) -> PathBuf {
        self.root.join("shop")
    }

    pub fn till(&self) -> PathBuf {
        self.root.join("till")
    }

    pub fn elsewhere(&self) -> PathBuf {
        self.root.join("elsewhere")
    }

    pub fn worktree(&self, name: &str) -> PathBuf {
        let folder = self.root.join(name);
        let place = folder.to_str().expect("text");
        git(&self.main(), &["worktree", "add", "-q", "-b", name, place]);
        folder
    }

    pub fn store(&self) -> TicketStore {
        TicketStore::of(&self.main()).expect("a store")
    }

    pub fn tickets(&self) -> PathBuf {
        self.main().join(".git/ontology-atlas/tickets")
    }

    pub fn text(&self, number: u32) -> String {
        fs::read_to_string(self.tickets().join(format!("T-{number}.md"))).expect("a ticket")
    }

    pub fn write(&self, number: u32, text: &str) {
        fs::create_dir_all(self.tickets()).expect("the folder");
        fs::write(self.tickets().join(format!("T-{number}.md")), text).expect("the ticket");
    }

    /// Writes ticket `of`, as if one without a name took it in a folder of its own.
    pub fn of_nobody(&self, of: u32) {
        let begun = self.store().begin(&asked("a", &["src/"])).expect("written");
        assert_eq!(begun.ticket().number, number(of));
        let taken = format!("folder: /gone/{of}\nasked_is:");
        self.write(of, &self.text(of).replacen("asked_is:", &taken, 1));
    }

    /// Its work began long ago, and not in the second in which the test does everything.
    pub fn began_long_ago(&self, of: u32) {
        let text = self.text(of);
        let began = text.lines().find(|it| it.starts_with("began:"));
        let long_ago = "began: 2025-01-01T00:00:00Z";
        self.write(of, &text.replace(began.expect("it began"), long_ago));
    }

    /// Begins a ticket for the work in `folder`.
    pub fn begin(&self, folder: &Path) -> Ticket {
        match self.begun(folder, &["src/"]) {
            Begun::New(ticket) => ticket,
            Begun::AlreadyOpen(ticket) => panic!("{} was open", ticket.number),
        }
    }

    pub fn begun(&self, folder: &Path, may_change: &[&str]) -> Begun {
        let store = self.store();
        let new = NewTicket {
            taker: Some(Taker {
                began: None,
                agent: Some("claude-code".into()),
                place: store.place_of(folder).expect("a worktree"),
            }),
            ..asked("show what this Mac spends", may_change)
        };
        store.begin(&new).expect("it begins")
    }
}

/// A ticket nobody works on.
pub fn asked(words: &str, may_change: &[&str]) -> NewTicket {
    NewTicket {
        written_by: WrittenBy::Agent,
        asked: words.into(),
        asked_is: AskedIs::TheirWords,
        title: None,
        plan: Plan {
            may_change: scopes(may_change),
            done_when: vec!["heat is shown".into(), "right with no fan".into()],
            ..Plan::default()
        },
        taker: None,
    }
}

pub fn scopes(texts: &[&str]) -> Vec<Scope> {
    let read = texts.iter().map(|text| Scope::of(text).expect("a place"));
    read.collect()
}

pub fn left(text: &str, about: &str) -> NewLeft {
    NewLeft {
        text: text.into(),
        about: about.into(),
        settled_by: Some(SettledBy::Person),
    }
}

pub fn checked(met: Met, how: Option<&str>) -> Checked {
    Checked {
        met,
        how: how.map(str::to_string),
    }
}

/// One word for each of the two points of [`asked`].
pub fn closed() -> Close {
    Close {
        done_when: vec![
            checked(Met::Met, Some("rail-icons.spec.ts passes")),
            checked(Met::NotChecked, None),
        ],
        ..Close::default()
    }
}

pub fn number(number: u32) -> TicketNumber {
    TicketNumber::new(number).expect("a number")
}

#[track_caller]
pub fn ticket(store: &TicketStore, of: u32) -> Ticket {
    match store.read(number(of)).expect("it is read") {
        Found::Ticket(ticket) => *ticket,
        found => panic!("T-{of} is {found:?}"),
    }
}

/// Adds a line to a file and commits it.
pub fn commit(folder: &Path, file: &str, line: &str) {
    commit_with(folder, file, line, &[]);
}

pub fn commit_with(folder: &Path, file: &str, line: &str, more: &[&str]) {
    let path = folder.join(file);
    fs::create_dir_all(path.parent().expect("a folder")).expect("folders");
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .expect("the file");
    writeln!(file, "{line}").expect("a line");
    git(folder, &["add", "-A"]);
    git(folder, &[&["commit", "-qm", line][..], more].concat());
}

#[track_caller]
pub fn git(folder: &Path, args: &[&str]) -> String {
    said_by(tries(folder, args, &[]), args)
}

/// [`git`] at another time, in seconds.
pub fn git_at(folder: &Path, seconds: i64, args: &[&str]) -> String {
    let date = format!("@{seconds} +0000");
    said_by(tries(folder, args, &[("GIT_COMMITTER_DATE", &date)]), args)
}

fn said_by(output: Output, args: &[&str]) -> String {
    let said = [output.stdout, output.stderr].map(|it| String::from_utf8_lossy(&it).into_owned());
    assert!(output.status.success(), "git {args:?}: {said:?}");
    said[0].trim().to_string()
}

fn tries(folder: &Path, args: &[&str], more: &[(&str, &str)]) -> Output {
    Command::new("git")
        .args(args)
        .current_dir(folder)
        .stdin(Stdio::null())
        .env("GIT_EDITOR", "true")
        .envs(more.iter().copied())
        .output()
        .expect("git starts")
}
