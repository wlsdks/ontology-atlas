//! An act asked by the page: its offer, its press and each step cross as the page reads them.

use std::convert::Infallible;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use act_door::{
    Became, CatalogueBuilder, Cleared, Door, Drained, OfferOf, Offered, Performs, Record, Turns,
};
use atlas_contract::{Act, Budget, Operation, Text, wire};
use confined_files::fault_points::{Fault, FaultRun};
use serde_json::{Value, json};
use tauri::ipc::{CallbackFn, InvokeResponse, InvokeResponseBody};
use tauri::test::MockRuntime;
use tauri::{AppHandle, Manager};

use super::{Body, MINT, Page};
use crate::transports::page::PageTransport;

/// Its two halves and its flush.
const OPERATIONS_OF_A_FIRST_LINE: usize = 3;
const HANG_DETECTOR: Duration = Duration::from_secs(20);

/// Labels stuck on a shelf, each of which can be held back by the test.
#[derive(Clone, Default)]
pub(crate) struct Labels(Arc<(Mutex<OnShelf>, Condvar)>);

#[derive(Default)]
struct OnShelf {
    stuck: usize,
    is_held: bool,
    waiting: usize,
}

impl Labels {
    pub(crate) fn stuck(&self) -> usize {
        self.0.0.lock().unwrap().stuck
    }

    pub(crate) fn hold(&self, is_held: bool) {
        self.0.0.lock().unwrap().is_held = is_held;
        self.0.1.notify_all();
    }

    pub(crate) fn until_one_waits(&self) {
        let now = self.0.0.lock().unwrap();
        let none = |now: &mut OnShelf| now.waiting == 0;
        let waited = self.0.1.wait_timeout_while(now, HANG_DETECTOR, none);
        assert!(!waited.unwrap().1.timed_out(), "no change began");
    }

    fn stick(&self) {
        let mut now = self.0.0.lock().unwrap();
        now.waiting += 1;
        self.0.1.notify_all();
        let mut now = self.0.1.wait_while(now, |now| now.is_held).unwrap();
        now.waiting -= 1;
        now.stuck += 1;
    }
}

struct ShelfLabel;

#[wire(input)]
pub(crate) struct ShelfLabelInput {
    book: Text<40>,
    and_book: Option<Text<40>>,
}

impl Operation for ShelfLabel {
    const NAME: &'static str = "shelf_label";
    const SUMMARY: &'static str = "Sticks a label on each book.";
}

impl Act for ShelfLabel {
    type Input = ShelfLabelInput;
    type Shown = Vec<String>;
    type Did = String;
    type Failure = Infallible;
}

impl Performs<ShelfLabel> for Labels {
    type Target = String;
    type Seen = bool;

    fn offer(&self, input: ShelfLabelInput, _: &Budget) -> OfferOf<ShelfLabel, Self> {
        let books = [Some(input.book), input.and_book].into_iter().flatten();
        let books: Vec<String> = books.map(|book| book.as_str().to_string()).collect();
        Ok(Offered {
            targets: books.iter().cloned().map(|book| (book, true)).collect(),
            shown: books,
        })
    }

    fn look(&self, _: &String) -> Result<bool, Infallible> {
        Ok(true)
    }

    fn recorded(book: &String, _: &bool) -> Record {
        Record::default().name("book", book)
    }

    fn perform(&self, cleared: Cleared<'_, String, bool>) -> Became<String, Infallible> {
        self.stick();
        Became::Done(cleared.target().clone())
    }
}

fn register(app: &AppHandle<MockRuntime>, catalogue: &mut CatalogueBuilder) {
    catalogue.act::<ShelfLabel>(app.state::<Labels>().inner().clone());
}

/// The app as the page meets it, with the one act above.
pub(crate) struct Acting(Page);

impl Acting {
    pub(crate) fn through(door: &Door) -> Self {
        let transport = PageTransport::new(Arc::clone(&MINT), register);
        let handler = transport.before(|_| false);
        Self(Page::through(door.clone(), handler))
    }

    pub(crate) fn labels(&self) -> Labels {
        self.0.app.state::<Labels>().inner().clone()
    }

    pub(crate) fn offer(&self, book: &str, and_book: Option<&str>) -> Value {
        let input = json!({ "book": book, "andBook": and_book });
        let asked = json!({ "ask": "offer", "input": input });
        match self.0.invoke("shelf_label", asked).reply {
            Ok(Body::Json(offered)) => serde_json::from_str(&offered).unwrap(),
            other => panic!("the offer answers: {other:?}"),
        }
    }

    pub(crate) fn press(&self, offered: &Value) -> Press {
        self.press_with(&json!({ "ask": "press", "id": offered["id"] }))
    }

    fn press_with(&self, asked: &Value) -> Press {
        Press(self.0.send("shelf_label", asked.clone()))
    }

    fn told(&self) -> Vec<(CallbackFn, usize, Value)> {
        let told = std::mem::take(&mut *self.0.channel.0.lock().unwrap());
        let read = |body| match body {
            Body::Json(text) => serde_json::from_str(&text).unwrap(),
            Body::Raw(bytes) => panic!("a step is JSON: {bytes:?}"),
        };
        let steps = told.into_iter();
        steps.map(|(to, at, body)| (to, at, read(body))).collect()
    }
}

/// A press whose reply is still to come.
pub(crate) struct Press(Receiver<InvokeResponse>);

impl Press {
    pub(crate) fn reply(self) -> Result<Value, Value> {
        match self.0.recv_timeout(HANG_DETECTOR).expect("it is answered") {
            InvokeResponse::Ok(InvokeResponseBody::Json(all)) => {
                Ok(serde_json::from_str(&all).unwrap())
            }
            InvokeResponse::Ok(InvokeResponseBody::Raw(bytes)) => panic!("not JSON: {bytes:?}"),
            InvokeResponse::Err(refusal) => Err(super::without_its_request(refusal.0)),
        }
    }
}

#[test]
fn an_offer_and_its_press_cross_with_each_step_on_the_channel_of_the_press() {
    let data = tempfile::tempdir().unwrap();
    let page = Acting::through(&Door::with_log_in(
        data.path().to_path_buf(),
        Turns::shared_with_nobody(),
    ));
    let offered = page.offer("Emma", Some("Silas Marner"));
    assert_eq!(offered["act"], "shelf_label");
    assert_eq!(offered["shown"], json!(["Emma", "Silas Marner"]));
    assert_eq!(page.labels().stuck(), 0, "an offer changes nothing");

    let press = json!({ "ask": "press", "id": offered["id"], "steps": "__CHANNEL__:7" });
    let [emma, silas] = ["Emma", "Silas Marner"].map(|did| json!({ "kind": "done", "did": did }));
    let all = json!([emma, silas]);
    assert_eq!(page.press_with(&press).reply(), Ok(all.clone()));
    let steps = [
        json!({ "n": 0, "became": null }),
        json!({ "n": 0, "became": emma }),
        json!({ "n": 1, "became": null }),
        json!({ "n": 1, "became": silas }),
    ];
    let steps = steps.into_iter().enumerate();
    let on_channel: Vec<_> = steps.map(|(at, step)| (CallbackFn(7), at, step)).collect();
    assert_eq!(page.told(), on_channel);

    assert_eq!(page.press(&offered).reply(), Ok(all), "pressed again");
    assert_eq!((page.labels().stuck(), page.told()), (2, Vec::new()));
}

#[test]
fn a_press_that_names_no_channel_for_its_steps_changes_nothing_and_its_offer_stands() {
    let data = tempfile::tempdir().unwrap();
    let page = Acting::through(&Door::with_log_in(
        data.path().to_path_buf(),
        Turns::shared_with_nobody(),
    ));
    let offered = page.offer("Emma", None);
    let press = json!({ "ask": "press", "id": offered["id"], "steps": "somewhere" });
    let refused = page.press_with(&press).reply().unwrap_err();
    assert_eq!(
        (&refused["code"], page.labels().stuck()),
        (&json!("invalid-input"), 0)
    );
    assert!(page.press(&offered).reply().is_ok());
}

#[test]
fn a_change_goes_on_to_its_ending_when_its_window_goes_away() {
    let data = tempfile::tempdir().unwrap();
    let door = Door::with_log_in(data.path().to_path_buf(), Turns::shared_with_nobody());
    let page = Acting::through(&door);
    let labels = page.labels();
    labels.hold(true);
    let offered = page.offer("Emma", Some("Silas Marner"));
    let press = json!({ "ask": "press", "id": offered["id"], "steps": "__CHANNEL__:7" });
    let nobody_hears = page.press_with(&press);
    labels.until_one_waits();
    page.0.window.destroy().unwrap();
    drop(nobody_hears);
    labels.hold(false);
    assert_eq!(door.drain(Instant::now() + HANG_DETECTOR), Drained::All);
    assert_eq!(labels.stuck(), 2);
    let log = std::fs::read_to_string(data.path().join("acts.log")).unwrap();
    assert_eq!(log.matches(r#""became":"done""#).count(), 2, "{log}");
}

/// The disk's answer reaches the app log by its kind and number; its text may name a path. The id is
/// the one the page shows and the act log holds.
#[test]
fn the_app_log_says_why_the_disk_kept_an_act_from_its_line_and_of_which_request() {
    log::set_logger(&super::APP_LOG).expect("no other test of this process keeps a log");
    log::set_max_level(log::LevelFilter::Warn);
    let data = tempfile::tempdir().unwrap();
    let in_the_way = data.path().join("a-file-where-the-folder-would-be");
    std::fs::write(&in_the_way, "").unwrap();
    let page = Acting::through(&Door::with_log_in(in_the_way, Turns::shared_with_nobody()));
    let mut said = Vec::new();
    for book in ["Emma", "Silas Marner"] {
        let offered = page.offer(book, None);
        let refused = page.press(&offered).reply().unwrap_err();
        assert_eq!(refused["code"], "cannot-record");
        said.push(format!(
            "operation shelf_label (request {}) failed: cannot-record (",
            offered["id"].as_str().unwrap()
        ));
    }
    let door = Door::with_log_in(data.path().join("app"), Turns::shared_with_nobody());
    door.unended().unwrap();
    let no_ending = {
        let log = data.path().join("app/acts.log");
        let _fails = FaultRun::under(&log, OPERATIONS_OF_A_FIRST_LINE, Fault::Fails);
        let page = Acting::through(&door);
        let offered = page.offer("Emma", None);
        page.press(&offered).reply().unwrap();
        let request = offered["id"].as_str().unwrap().to_string();
        format!("a line of shelf_label (request {request}) is not in the act log (")
    };
    said.push(no_ending);
    let lines = super::APP_LOG.0.lock().unwrap().join("\n");
    for said in said {
        assert!(lines.contains(&said), "[R-OBS-4] {said}: {lines}");
    }
    assert!(
        !lines.contains("in-the-way") && !lines.contains("a-file-where"),
        "{lines}"
    );
}
