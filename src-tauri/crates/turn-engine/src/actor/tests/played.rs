use std::collections::{HashMap, VecDeque};
use std::time::Duration;

use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};
use turn_judge::{
    AgentRuns, Asking, Copies, JudgeFacts, Known, OpenedFolders, Placed, StartedBy, TurnTools,
    Work, judge,
};

use crate::actor::*;
use crate::conversation::tests::{SESSION, a_program, beginning, request};
use crate::conversation::{
    Change, EndBecause, LogNote, Remark, Remembered, Resume, RowBody, Standing, TurnId,
    TurnOutcome, View,
};
use agent_protocol::test_goldens::value;
use agent_protocol::{AgentLine, ModelId, OptionId};

/// Runs a test whose clock goes on only while everybody waits.
pub(super) fn still(test: impl Future<Output = ()>) {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .start_paused(true)
        .build()
        .unwrap();
    runtime.block_on(test);
}

/// What the conversation had the app do and the test has not taken.
#[derive(Debug)]
pub(super) enum Did {
    Judge(Judging, oneshot::Sender<Says>),
    Allow(JudgedAnswer),
    Undo(UndoStep),
}

#[derive(Debug)]
enum Told {
    Did(Did),
    Wrote(String, oneshot::Sender<()>),
    Published(Change),
    Stands(Standing),
    Ended(TurnId, TurnOutcome),
    EndProgram(EndBecause),
}

struct App(mpsc::Sender<Told>);

impl App {
    fn tell(&self, told: Told) {
        self.0.try_send(told).expect("the test takes everything");
    }
}

impl Host for App {
    fn write(&mut self, line: String, written: oneshot::Sender<()>) {
        self.tell(Told::Wrote(line, written));
    }

    fn end_program(&mut self, because: EndBecause) {
        self.tell(Told::EndProgram(because));
    }

    fn publish(&mut self, change: Change) {
        self.tell(Told::Published(change));
    }

    fn stands(&mut self, standing: Standing) {
        self.tell(Told::Stands(standing));
    }

    fn judge(&mut self, judging: Judging, found: oneshot::Sender<Says>) {
        self.tell(Told::Did(Did::Judge(judging, found)));
    }

    fn allow(&mut self, judged: JudgedAnswer) {
        self.tell(Told::Did(Did::Allow(judged)));
    }

    fn undo(&mut self, step: UndoStep) {
        self.tell(Told::Did(Did::Undo(step)));
    }

    fn turn_ended(&mut self, turn: TurnId, outcome: &TurnOutcome) {
        self.tell(Told::Ended(turn, outcome.clone()));
    }

    fn remember(&mut self, _: Remembered) {}

    fn remember_model(&mut self, _: ModelId) {}

    fn log(&mut self, _: LogNote) {}
}

pub(super) struct Played {
    pub(super) handle: ConversationHandle,
    pub(super) lines: ProgramLines,
    pub(super) ends: JoinHandle<()>,
    told: mpsc::Receiver<Told>,
    calls: HashMap<String, VecDeque<Value>>,
    /// Every line, by its method or as `answer <id> <option>`.
    pub(super) written: Vec<String>,
    pub(super) loses_lines: bool,
    /// Its pipe is full: a line is given and nobody says that it arrived.
    pub(super) keeps_lines: Option<Vec<oneshot::Sender<()>>>,
    pub(super) did: VecDeque<Did>,
    pub(super) shown: View,
    pub(super) changes: Vec<Change>,
    pub(super) standing: Option<Standing>,
    pub(super) ended: Vec<(TurnId, TurnOutcome)>,
    pub(super) ended_programs: Vec<EndBecause>,
}

fn held_in() -> HeldIn {
    HeldIn {
        conversation: "talk-1".to_string(),
        atlas_server: Some("atlas".to_string()),
    }
}

pub(super) fn terms() -> TurnTerms {
    TurnTerms {
        started_by: StartedBy::Person,
        folders: OpenedFolders::new("/vault", None),
        work: Work::Changes,
        within: None,
        tools: TurnTools::default(),
        wants_large_answers: false,
    }
}

impl Played {
    /// A conversation whose program is open and rests in the mode that asks.
    pub(super) async fn resting(asking: Asking) -> Self {
        let (tells, told) = mpsc::channel(1024);
        let on = Handle::current();
        let held = hold(&on, held_in(), a_program(), asking, App(tells));
        let Held { handle, ends } = held;
        // The setting is the conversation's own, whatever the beginning says.
        let beginning = beginning(Resume::New, Asking::EveryWrite);
        let lines = handle.open(beginning).await.unwrap().unwrap();
        let mut app = Self {
            handle,
            lines,
            ends,
            told,
            calls: HashMap::new(),
            written: Vec::new(),
            loses_lines: false,
            keeps_lines: None,
            did: VecDeque::new(),
            shown: View::default(),
            changes: Vec::new(),
            standing: None,
            ended: Vec::new(),
            ended_programs: Vec::new(),
        };
        app.settle().await;
        app.opens().await;
        app
    }

    /// The program answers all it is asked as it opens.
    pub(super) async fn opens(&mut self) {
        self.answers("initialize", json!({ "protocolVersion": 1 }))
            .await;
        let modes = json!({
            "sessionId": SESSION,
            "modes": {
                "currentModeId": "default",
                "availableModes": [{ "id": "default", "name": "Default" }],
            },
        });
        self.answers("session/new", modes).await;
        assert_eq!(self.standing, Some(Standing::Rests), "{:?}", self.written);
    }

    /// Nobody can reach the conversation any more.
    pub(super) async fn let_go(&mut self) {
        let another = hold(
            &Handle::current(),
            held_in(),
            a_program(),
            Asking::EveryWrite,
            App(mpsc::channel(8).0),
        );
        drop(std::mem::replace(&mut self.handle, another.handle));
        self.settle().await;
    }

    /// Takes whatever happens until everybody waits.
    pub(super) async fn settle(&mut self) {
        tokio::time::sleep(Duration::from_millis(1)).await;
        while let Ok(told) = self.told.try_recv() {
            match told {
                Told::Did(did) => self.did.push_back(did),
                Told::Wrote(line, written) => self.wrote_line(&line, written),
                Told::Published(change) => {
                    self.shown.take(&change);
                    self.changes.push(change);
                }
                Told::Stands(standing) => self.standing = Some(standing),
                Told::Ended(turn, outcome) => self.ended.push((turn, outcome)),
                Told::EndProgram(because) => self.ended_programs.push(because),
            }
        }
        // A line that was lost is told in the next step.
        tokio::time::sleep(Duration::from_millis(1)).await;
        if !self.told.is_empty() {
            Box::pin(self.settle()).await;
        }
    }

    fn wrote_line(&mut self, line: &str, written: oneshot::Sender<()>) {
        let line = value(line);
        let method = line["method"].as_str().unwrap_or_default().to_string();
        if method.is_empty() {
            let chosen = &line["result"]["outcome"]["optionId"];
            let chosen = chosen.as_str().unwrap_or("cancelled");
            self.written.push(format!("answer {} {chosen}", line["id"]));
        } else {
            self.written.push(method.clone());
        }
        if self.loses_lines {
            return;
        }
        match &mut self.keeps_lines {
            Some(kept) => kept.push(written),
            None => drop(written.send(())),
        }
        if line.get("id").is_some() && !method.is_empty() {
            let calls = self.calls.entry(method).or_default();
            calls.push_back(line["id"].clone());
        }
    }

    pub(super) fn wrote(&self, method: &str) -> bool {
        self.written.iter().any(|line| line == method)
    }

    pub(super) fn answers_written(&self) -> Vec<&str> {
        let lines = self.written.iter().map(String::as_str);
        lines.filter(|line| line.starts_with("answer ")).collect()
    }

    pub(super) async fn says(&mut self, line: Value) {
        let line = AgentLine::read(line.to_string());
        self.lines.tell(FromProgram::Said(line)).await.unwrap();
        self.settle().await;
    }

    pub(super) async fn updates(&mut self, update: Value) {
        self.says(told_update(&update)).await;
    }

    pub(super) async fn answers(&mut self, method: &str, result: Value) {
        let id = self.calls.get_mut(method).and_then(VecDeque::pop_front);
        let id = id.unwrap_or_else(|| panic!("no open {method}: {:?}", self.written));
        self.says(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
            .await;
    }

    /// A turn that has its undo, and whose request is with the program.
    pub(super) async fn asks(&mut self, text: &str) -> TurnId {
        let sent = self.handle.prompt(request(text), terms()).await;
        let turn = sent.unwrap().answer.unwrap();
        self.settle().await;
        self.gives_undo(UndoTaken::Ready).await;
        turn
    }

    pub(super) async fn gives_undo(&mut self, answer: UndoTaken) {
        let begins = |did: &Did| matches!(did, Did::Undo(UndoStep::Begin { .. }));
        let at = self.did.iter().position(begins).expect("a turn begins");
        let Some(Did::Undo(UndoStep::Begin { taken, .. })) = self.did.remove(at) else {
            unreachable!()
        };
        taken.send(answer).unwrap();
        self.settle().await;
    }

    /// The program asks before a call it names `tool`.
    pub(super) async fn wants(&mut self, id: u64, tool: &str, input: Value) {
        self.wants_in(SESSION, id, tool, input).await;
    }

    pub(super) async fn wants_of_kind(&mut self, kind: &str, id: u64, tool: &str, input: Value) {
        self.asks_for(SESSION, kind, id, tool, input).await;
    }

    pub(super) async fn wants_in(&mut self, session: &str, id: u64, tool: &str, input: Value) {
        self.asks_for(session, "edit", id, tool, input).await;
    }

    async fn asks_for(&mut self, session: &str, kind: &str, id: u64, tool: &str, input: Value) {
        self.updates(json!({
            "sessionUpdate": "tool_call", "toolCallId": format!("call-{id}"), "title": tool,
            "kind": kind, "status": "pending", "rawInput": input,
        }))
        .await;
        self.says(json!({
            "jsonrpc": "2.0", "id": id, "method": "session/request_permission",
            "params": {
                "sessionId": session,
                "toolCall": {
                    "toolCallId": format!("call-{id}"), "title": tool, "kind": kind,
                    "rawInput": input,
                },
                "options": [
                    { "optionId": "allow", "kind": "allow_once", "name": "Allow" },
                    { "optionId": "reject", "kind": "reject_once", "name": "Reject" },
                ],
            },
        }))
        .await;
    }

    pub(super) async fn wants_to_write(&mut self, id: u64) {
        let file = format!("/vault/{id}.md");
        self.wants(id, "Write", json!({ "file_path": file })).await;
    }

    pub(super) async fn wants_to_remove(&mut self, id: u64) {
        let input = json!({ "slug": format!("concept-{id}"), "confirm": true });
        self.wants(id, "mcp__atlas__delete_concept", input).await;
    }

    /// The next question for the judge, and where its answer goes.
    pub(super) fn question(&mut self) -> Option<(Judging, oneshot::Sender<Says>)> {
        let judges = |did: &Did| matches!(did, Did::Judge(..));
        let at = self.did.iter().position(judges)?;
        match self.did.remove(at)? {
            Did::Judge(judging, found) => Some((judging, found)),
            Did::Allow(_) | Did::Undo(_) => None,
        }
    }

    /// Has the next question judged by the real rules, on a disk where everything is fine.
    pub(super) async fn judges(&mut self) {
        let (judging, found) = self.question().expect("a question");
        found.send(judged(&judging)).unwrap();
        self.settle().await;
    }

    pub(super) fn allowed(&mut self) -> Option<JudgedAnswer> {
        let allows = |did: &Did| matches!(did, Did::Allow(_));
        let at = self.did.iter().position(allows)?;
        match self.did.remove(at)? {
            Did::Allow(judged) => Some(judged),
            Did::Judge(..) | Did::Undo(_) => None,
        }
    }

    /// Carries the judge's allow through the door.
    pub(super) async fn carries(&mut self) -> AllowTaken {
        let judged = self.allowed().expect("an allow");
        let taken = self.handle.allow(judged).await.unwrap().answer;
        self.settle().await;
        taken
    }

    pub(super) async fn person_answers(&mut self, option: &str, rest: Rest) -> Answered {
        let card = self.shown.cards.first().expect("a card").id;
        let answer = PersonAnswer {
            ask: card,
            option: Some(OptionId::new(option)),
            rest,
        };
        let answered = self.handle.answer(answer).await.unwrap().answer;
        self.settle().await;
        answered
    }

    pub(super) fn undo_steps(&mut self) -> Vec<String> {
        let steps = std::mem::take(&mut self.did).into_iter();
        let steps = steps.filter_map(|did| match did {
            Did::Undo(UndoStep::Begin { .. }) => Some("begin".to_string()),
            Did::Undo(UndoStep::CallBegan { call, may }) => {
                Some(format!("{} began {may:?}", call.as_str()))
            }
            Did::Undo(UndoStep::CallEnded { call, may }) => {
                Some(format!("{} ended {may:?}", call.as_str()))
            }
            Did::Undo(UndoStep::CloseGroup) => Some("close".to_string()),
            Did::Undo(UndoStep::End { .. }) => Some("end".to_string()),
            Did::Judge(..) | Did::Allow(_) => None,
        });
        steps.collect()
    }

    pub(super) fn remarks(&self) -> Vec<&Remark> {
        let rows = self.shown.rows.iter();
        let remarks = rows.filter_map(|row| match &row.body {
            RowBody::Remark { remark } => Some(remark),
            _ => None,
        });
        remarks.collect()
    }

    pub(super) fn agent_words(&self) -> Vec<&str> {
        let rows = self.shown.rows.iter();
        let words = rows.filter_map(|row| match &row.body {
            RowBody::Agent { text: words } => Some(words.as_str()),
            _ => None,
        });
        words.collect()
    }
}

pub(super) fn told_update(update: &Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "method": "session/update",
        "params": { "sessionId": SESSION, "update": update },
    })
}

pub(super) fn judged(judging: &Judging) -> Says {
    let facts = JudgeFacts {
        place: Known::Yes(Placed::InVault),
        agent_runs: Known::Yes(AgentRuns::InTheVault),
        copies: Known::Yes(Copies::EveryFile),
        organization_fits: Known::Yes(None),
        undo: judging.turn.undo,
        removals: judging.turn.removals,
        ..JudgeFacts::UNREAD
    };
    let verdict = judging.put(|request| judge(judging.mandate.as_ref(), request, &facts));
    Says::Judge(verdict.expect("a question that can be read"))
}

pub(super) fn answer_of<T>(taken: Result<Taken<T>, Gone>) -> Result<T, Gone> {
    taken.map(|taken| taken.answer)
}
