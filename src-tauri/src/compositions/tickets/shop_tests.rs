//! A repository `shop` with worktrees beside it, whose agents, started tasks and map a test plays.

use std::cell::OnceCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use act_door::{CatalogueBuilder, Door, Turns};
use atlas_contract::{Budget, Fetch, Fetches};
use folder_answers::evidence::{
    Belonging, CodeFolders, ConceptNames, ConceptReach, EvidenceRows, FileConcepts, Placing,
    SourceChoice,
};
use folder_answers::listed_folder::of_listed_folder;
use serde::Serialize;
use serde_json::{Value, json};
use task_changes::TaskId;
use test_acts::Acts;
use tokio::runtime::Builder;
use work_tickets::{
    Addition, AskedIs, Checked, Close, Met, NewLeft, NewTicket, Plan, Scope, Taker, Ticket,
    TicketNumber, TicketStore, WrittenBy,
};

use super::agents::TalkNow;
use super::held::Read;
use super::operations::register;
use super::reads::{Later, Needs, Reads};
use super::repository::locked;
use crate::agent_sessions::for_tickets::AgentSeen;
use crate::open_vault::{FilesAndCode, Reach};
use crate::test_folder::TestFolder;
use crate::transports::page::tests::MINT;

/// The concepts of the played map, each with the folder its files are in.
const MAP: [(&str, &str); 2] = [("capabilities/pay", "src/pay/"), ("domains/money", "src/")];

type FindNames = dyn Fn() -> Option<Arc<ConceptNames>> + Send + Sync;

#[derive(Default)]
pub(super) struct Played {
    /// `None` on a computer that does not tell.
    pub(super) sessions: Option<Vec<AgentSeen>>,
    pub(super) tasks: Vec<(TaskId, PathBuf)>,
    pub(super) talks: Vec<TalkNow>,
    /// How many more files each concept of the map cites, none of them there.
    pub(super) cites_more: usize,
    /// What the concepts of the map are called.
    pub(super) names: Option<Box<FindNames>>,
    pub(super) cache: Option<PathBuf>,
    /// The list of the app has the folders no more.
    pub(super) is_off_the_list: bool,
    /// The map moves on once it told of places so many times more.
    pub(super) map_moves_after: Option<usize>,
    pub(super) background: Background,
    /// In place of the two concepts of [`MAP`].
    pub(super) map: Option<RealMap>,
}

/// What becomes of the work a fetch leaves for the background.
#[derive(Default)]
pub(super) enum Background {
    #[default]
    LeavesIt,
    Runs,
    Holds(Vec<Later>),
}

/// The rule the app itself places files by, over the notes of one folder and the code of the shop.
pub(super) struct RealMap {
    rows: EvidenceRows,
    choice: SourceChoice,
    concepts: FileConcepts,
    folders: CodeFolders,
    code: PathBuf,
    vault: PathBuf,
}

impl RealMap {
    pub(super) fn of(vault: &Path, code: &Path) -> Self {
        let code = confined_files::real_path(code).unwrap();
        let (rows, choice) = (rows_in(vault).unwrap(), SourceChoice::default());
        let mut folders = CodeFolders::default();
        folders.add(code.to_str().unwrap(), 0);
        Self {
            concepts: FileConcepts::of(&rows, &choice),
            rows,
            choice,
            folders,
            code,
            vault: vault.to_path_buf(),
        }
    }

    fn told(&self, files: &[Vec<String>], concepts: &[String]) -> FilesAndCode {
        let reach = self.rows.reach_of(&self.choice, concepts);
        let files = self.concepts.belongings(&self.folders, &[], files, &reach);
        let mut reach_of = HashMap::new();
        for (slug, of) in &reach {
            let of_it = Reach {
                notes: of.notes.clone(),
                cites: of
                    .cites
                    .iter()
                    .map(|(_, path)| self.code.join(path))
                    .collect(),
                roots: vec![self.code.clone()],
            };
            reach_of.insert(slug.clone(), of_it);
        }
        let code = |of: ConceptReach| of.paths.into_iter().map(|(_, path)| self.code.join(path));
        let code_of = reach
            .into_iter()
            .map(|(slug, of)| (slug, code(of).collect()));
        FilesAndCode {
            files,
            code_of: code_of.collect(),
            reach_of,
        }
    }
}

pub(super) struct Shop {
    pub(super) root: TestFolder,
    pub(super) reads: Reads,
    pub(super) played: Arc<Mutex<Played>>,
    acts: OnceCell<Acts>,
}

pub(super) fn rows_in(vault: &Path) -> Option<EvidenceRows> {
    let root = confined_files::VaultRoot::open(vault).ok()?;
    of_listed_folder(root, |folder, _| EvidenceRows::of(folder)).ok()?
}

fn needs(played: &Arc<Mutex<Played>>, shop: PathBuf) -> Needs {
    let of_the_map = Arc::clone(played);
    Needs {
        // As in the app, a folder taken off the list stays granted.
        is_granted: |folder| !folder.ends_with("not-granted"),
        is_listed: Box::new({
            let played = Arc::clone(played);
            move |_| !locked(&played).is_off_the_list
        }),
        belongings: Box::new(move |map, files, concepts| {
            let has = |concept: &str| concepts.iter().any(|one| one == concept);
            let mut played = locked(&of_the_map);
            if let Some(left) = &mut played.map_moves_after {
                *left = left.checked_sub(1)?;
            }
            if let Some(real) = &played.map {
                return (map.revision == 3).then(|| real.told(files, concepts));
            }
            let cites_more = played.cites_more;
            let code_in = |folder: &str| {
                let more = (0..cites_more).map(|at| format!("{folder}more/{at}.ts"));
                let code = std::iter::once(folder.to_string()).chain(more);
                code.map(|path| shop.join(path)).collect()
            };
            (map.revision == 3).then(|| FilesAndCode {
                files: files.iter().map(|names| belongs(names)).collect(),
                code_of: MAP
                    .iter()
                    .filter(|(concept, _)| has(concept))
                    .map(|(concept, folder)| ((*concept).to_string(), code_in(folder)))
                    .collect(),
                ..FilesAndCode::default()
            })
        }),
        names: Box::new({
            let played = Arc::clone(played);
            move |map| {
                let played = locked(&played);
                if let Some(real) = &played.map {
                    return Some(real.rows.concept_names());
                }
                played.names.as_ref().filter(|_| map.revision == 3)?()
            }
        }),
        folder_of_map: Box::new({
            let played = Arc::clone(played);
            move |map| {
                let played = locked(&played);
                let real = played.map.as_ref().filter(|_| map.revision == 3)?;
                Some(real.vault.clone())
            }
        }),
        sessions: Box::new({
            let played = Arc::clone(played);
            move |_| locked(&played).sessions.clone()
        }),
        tasks: Box::new({
            let played = Arc::clone(played);
            move |_| locked(&played).tasks.clone()
        }),
        talks: Box::new({
            let played = Arc::clone(played);
            move || locked(&played).talks.clone()
        }),
        holds_secret: crate::WHAT_IS_SECRET.of_the_list,
        environment: || std::env::vars_os().collect(),
        cache: Box::new({
            let played = Arc::clone(played);
            move || locked(&played).cache.clone()
        }),
        // A test has the background look when it wants it to.
        later: Box::new({
            let played = Arc::clone(played);
            move |work| match &mut locked(&played).background {
                Background::LeavesIt => {}
                Background::Runs => {
                    std::thread::spawn(work);
                }
                Background::Holds(works) => works.push(work),
            }
        }),
    }
}

fn belongs(names: &[String]) -> Belonging {
    let is_in = |folder: &str| {
        names
            .iter()
            .any(|name| name.contains(&format!("/{folder}")))
    };
    let claimed = MAP.iter().filter(|(_, folder)| is_in(folder));
    let claimed_by: Vec<String> = claimed.map(|(concept, _)| (*concept).to_string()).collect();
    Belonging {
        place: match claimed_by.first() {
            Some(note) if note.starts_with("capabilities") => Placing::Concept {
                concept: note.replace("capabilities/", "capability:"),
                note: note.clone(),
            },
            _ => Placing::Nowhere,
        },
        lies_in: claimed_by,
        lies_near: Vec::new(),
    }
}

impl Shop {
    pub(super) fn new() -> Self {
        let root = TestFolder::plain("tickets");
        let shop = root.join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        let made = Self::over(root);
        made.commit("shop", "README.md", "a shop\n");
        made
    }

    /// `root` has a repository `shop` already.
    pub(super) fn over(root: TestFolder) -> Self {
        let played = Arc::new(Mutex::new(Played {
            sessions: Some(Vec::new()),
            ..Played::default()
        }));
        // The map tells of its code folder in this spelling.
        let shop = confined_files::real_path(&root.join("shop")).unwrap();
        let reads = Reads::of(needs(&played, shop));
        Self {
            root,
            reads,
            played,
            acts: OnceCell::new(),
        }
    }

    pub(super) fn at(&self, name: &str) -> PathBuf {
        self.root.join(name)
    }

    pub(super) fn store(&self) -> TicketStore {
        TicketStore::of(&self.at("shop")).unwrap()
    }

    pub(super) fn git(&self, folder: &str, args: &[&str]) -> String {
        git(&self.at(folder), args)
    }

    pub(super) fn commit(&self, folder: &str, file: &str, text: &str) -> String {
        self.write(folder, file, text);
        self.git(folder, &["add", "-A"]);
        self.git(folder, &["commit", "-qm", file]);
        self.git(folder, &["rev-parse", "HEAD"])
    }

    pub(super) fn write(&self, folder: &str, file: &str, text: &str) {
        let path = self.at(folder).join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    /// A worktree on a new branch of its name.
    pub(super) fn worktree(&self, name: &str) {
        let folder = self.at(name);
        let folder = folder.to_str().unwrap();
        self.git("shop", &["worktree", "add", "-q", "-b", name, folder]);
    }

    pub(super) fn remove_worktree(&self, name: &str) {
        let folder = self.at(name);
        let folder = folder.to_str().unwrap();
        self.git("shop", &["worktree", "remove", "--force", folder]);
        self.git("shop", &["branch", "-qD", name]);
    }

    /// An agent begins a ticket for its work in `folder`.
    pub(super) fn begin(&self, folder: &str, may_change: &[&str]) -> TicketNumber {
        self.begin_with(folder, may_change, Plan::default())
    }

    pub(super) fn begin_with(&self, folder: &str, may_change: &[&str], plan: Plan) -> TicketNumber {
        let store = self.store();
        let new = NewTicket {
            written_by: WrittenBy::Agent,
            asked: format!("change {folder}"),
            asked_is: AskedIs::MySummary,
            title: None,
            plan: Plan {
                may_change: scopes(may_change),
                ..plan
            },
            taker: Some(Taker {
                began: None,
                agent: Some("claude-code".into()),
                place: store.place_of(&self.at(folder)).unwrap(),
            }),
        };
        store.begin(&new).unwrap().ticket().number
    }

    pub(super) fn ticket(&self, number: TicketNumber) -> Ticket {
        match Read::of(&self.store(), number) {
            Some(Read::Ticket(ticket)) => Ticket::clone(&ticket),
            read => panic!("{number} is {read:?}"),
        }
    }

    /// Closes the ticket and leaves `left`, each a text and its label.
    pub(super) fn close(&self, number: TicketNumber, left: &[(&str, &str)]) {
        let points = self.ticket(number).done_when.len();
        let left = left.iter().map(|(text, about)| NewLeft {
            text: (*text).to_string(),
            about: (*about).to_string(),
            settled_by: None,
        });
        let close = Close {
            done_when: vec![
                Checked {
                    met: Met::Met,
                    how: None
                };
                points
            ],
            not_checked: left.collect(),
            ..Close::default()
        };
        self.store().add(number, &[Addition::Close(close)]).unwrap();
    }

    /// Edits the file of a ticket by hand.
    pub(super) fn edit(&self, number: TicketNumber, edit: impl FnOnce(String) -> String) {
        let file = self.store().file_of(number);
        let text = std::fs::read_to_string(&file).unwrap();
        std::fs::write(file, edit(text)).unwrap();
    }

    pub(super) fn text(&self, number: TicketNumber) -> String {
        std::fs::read_to_string(self.store().file_of(number)).unwrap()
    }

    /// The background look, until it finds nothing new to write.
    pub(super) fn look(&self) {
        for _ in 0..2 {
            let asked = self.reads.asked(self.at("shop").to_str().unwrap());
            let asked = asked.unwrap_or_else(|why| panic!("{why:?}"));
            let looking = asked.repository.begins_to_look().expect("no other looks");
            looking.look(&asked.store, &self.reads.needs);
        }
    }

    pub(super) fn plays(&self, play: impl FnOnce(&mut Played)) {
        play(&mut locked(&self.played));
    }

    /// The answer of the fetch `F` about the folder `shop`, with `more` beside its path.
    pub(super) fn told<F>(&self, more: Value) -> Value
    where
        F: Fetch,
        F::Output: Serialize,
        Reads: Fetches<F>,
    {
        self.told_of::<F>("shop", more)
    }

    pub(super) fn told_of<F>(&self, folder: &str, mut more: Value) -> Value
    where
        F: Fetch,
        F::Output: Serialize,
        Reads: Fetches<F>,
    {
        more["repositoryPath"] = json!(self.at(folder));
        let input = serde_json::from_value(more).unwrap();
        let answer = Fetches::<F>::fetch(&self.reads, input, &Budget::of(F::DEADLINE));
        serde_json::to_value(answer.unwrap_or_else(|_| panic!("it was late"))).unwrap()
    }

    /// Presses the act `name` on what `more` says beside the path.
    pub(super) fn press(&self, name: &str, more: Value) -> Result<Value, &'static str> {
        self.press_in("shop", name, more)
    }

    pub(super) fn press_in(
        &self,
        folder: &str,
        name: &str,
        mut more: Value,
    ) -> Result<Value, &'static str> {
        more["repositoryPath"] = json!(self.at(folder));
        let acts = self.acts.get_or_init(|| {
            let door = Door::with_log_in(self.at("app"), Turns::shared_with_nobody());
            let mut catalogue = CatalogueBuilder::with_door(door);
            register(&mut catalogue, &self.reads);
            Acts::of(catalogue, Builder::new_multi_thread(), || MINT.caller())
        });
        let offer = acts.offer(name, &more)?;
        let mut ended = acts.pressed(&offer)?;
        Ok(ended[0].take())
    }
}

pub(super) fn held_map() -> Value {
    json!({ "openId": 1, "revision": 3, "look": 0 })
}

pub(super) fn scopes(texts: &[&str]) -> Vec<Scope> {
    texts.iter().map(|text| Scope::of(text).unwrap()).collect()
}

pub(super) fn git(folder: &Path, args: &[&str]) -> String {
    let ended = Command::new("git").args(args).current_dir(folder).output();
    let ended = ended.unwrap();
    let said = String::from_utf8_lossy(&ended.stderr);
    assert!(ended.status.success(), "git {args:?}: {said}");
    String::from_utf8(ended.stdout).unwrap().trim().to_string()
}

/// The crash tests run on Unix alone.
#[cfg(unix)]
pub(crate) mod crash {
    use act_door::{CatalogueBuilder, Door};
    use serde_json::json;

    use super::{Shop, register};
    use crate::act_crash_tests::Scene;

    /// One of the acts on a shop with a ticket that left a line.
    pub(crate) fn ticket_scene(act: &str, door: Door) -> Scene {
        let shop = Shop::new();
        shop.worktree("pay");
        let number = shop.begin("pay", &["src/"]);
        shop.close(number, &[("dark mode", "dark mode")]);
        let file = shop.store().file_of(number);
        let line = json!({ "ticket": "T-1", "line": "L1" });
        let seen = || {
            let rule = super::super::rule::RuleFiles::of(&shop.at("shop"));
            rule.unwrap_or_else(|name| panic!("{name}")).seen()
        };
        let (mut input, flips) = match act {
            "ticket_write" => (
                json!({ "asked": "pay by card", "from": [] }),
                file.with_file_name("T-2.md"),
            ),
            "ticket_settle" => (json!({ "lines": [line], "how": "not-needed" }), file),
            "ticket_remove" => (json!({ "number": "T-1", "how": "remove" }), file),
            "tickets_rule_add" => (json!({ "seen": seen() }), shop.at("shop/AGENTS.md")),
            "tickets_rule_take_back" => {
                let added = shop.press("tickets_rule_add", json!({ "seen": seen() }));
                assert_eq!(added.unwrap()["kind"], "done");
                (json!({}), shop.at("shop/AGENTS.md"))
            }
            _ => panic!("{act} is no act on tickets"),
        };
        input["repositoryPath"] = json!(shop.at("shop"));
        let mut catalogue = CatalogueBuilder::with_door(door);
        register(&mut catalogue, &shop.reads);
        Scene {
            catalogue,
            input,
            flips,
            keeps: Box::new(shop),
        }
    }
}
