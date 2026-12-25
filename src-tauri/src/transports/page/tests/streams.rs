//! A stream asked by the page, through the test runtime's own channels and replies.

use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use act_door::{Attached, CatalogueBuilder, Opens, StreamOwner};
use atlas_contract::{FailureClass, FailureCode, Operation, Stream, WireOutput, lists_codes, wire};
use serde::{Serialize, Serializer};
use serde_json::{Value, json};
use tauri::ipc::CallbackFn;
use tauri::test::MockRuntime;
use tauri::{AppHandle, Manager};

use super::{Body, MINT, Page, command_list, json_text};
use crate::transports::page::{PageStreams, PageTransport};

const HANG_DETECTOR: Duration = Duration::from_secs(20);

/// The one shelf there may be, whose owner the test holds through the app.
#[derive(Clone, Default)]
pub(super) struct Shelves(Arc<Mutex<Option<StreamOwner<ShelfBooks>>>>);

struct ShelfBooks;

#[wire(input)]
struct ShelfBooksInput {
    is_open: bool,
}

#[wire(output)]
#[derive(Clone, Default)]
struct ShelfBooksSnapshot {
    titles: Vec<String>,
}

struct NoShelf;

#[lists_codes]
impl FailureCode for NoShelf {
    fn code(&self) -> &'static str {
        "no-shelf"
    }

    fn class(&self) -> FailureClass {
        FailureClass::Changed
    }
}

impl Operation for ShelfBooks {
    const NAME: &'static str = "shelf_books";
    const SUMMARY: &'static str = "Each book as it is put on the shelf.";
}

impl Stream for ShelfBooks {
    const NEVER_WAITS: &'static str = "it is in memory";
    type Input = ShelfBooksInput;
    type Snapshot = ShelfBooksSnapshot;
    type Item = String;
    type Failure = NoShelf;

    fn fold(present: &mut ShelfBooksSnapshot, title: String) {
        present.titles.push(title);
    }
}

impl Opens<ShelfBooks> for Shelves {
    fn open(&self, input: ShelfBooksInput) -> Result<Attached<ShelfBooks>, NoShelf> {
        let owner = self.0.lock().unwrap();
        let owner = owner.as_ref().filter(|_| input.is_open);
        owner.map(StreamOwner::attach).ok_or(NoShelf)
    }
}

fn register(app: &AppHandle<MockRuntime>, catalogue: &mut CatalogueBuilder) {
    catalogue.stream::<ShelfBooks>(app.state::<Shelves>().inner().clone());
    catalogue.stream::<TornBooks>(app.state::<Shelves>().inner().clone());
}

impl Page {
    fn at_a_shelf() -> Self {
        let transport = PageTransport::new(Arc::clone(&MINT), register);
        let page = Self::answered_by(transport.before(command_list()));
        *page.app.state::<Shelves>().0.lock().unwrap() =
            Some(StreamOwner::new(ShelfBooksSnapshot::default()));
        page
    }

    fn put(&self, title: &str) {
        let shelves = self.app.state::<Shelves>();
        let owner = shelves.0.lock().unwrap();
        owner.as_ref().unwrap().publish(title.to_string()).unwrap();
    }

    /// `send`, since `invoke` takes what the channels brought.
    fn asks(&self, asked: Value) -> Result<Body, Value> {
        let replied = self.send("shelf_books", asked);
        match replied.recv_timeout(HANG_DETECTOR).expect("an answer") {
            tauri::ipc::InvokeResponse::Ok(body) => Ok(body.into()),
            tauri::ipc::InvokeResponse::Err(refusal) => Err(super::without_its_request(refusal.0)),
        }
    }

    fn opens(&self, channel: u32) -> Result<Body, Value> {
        let frames = format!("__CHANNEL__:{channel}");
        self.asks(json!({ "ask": "open", "input": { "isOpen": true }, "frames": frames }))
    }

    fn acknowledges(&self, attachment: u32, through: u64) -> Result<Body, Value> {
        self.asks(json!({ "ask": "acknowledge", "attachment": attachment, "through": through }))
    }

    fn part(&self, attachment: u32, at: u64, from: usize) -> Vec<u8> {
        let ask = json!({ "ask": "part", "attachment": attachment, "at": at, "from": from });
        match self.asks(ask) {
            Ok(Body::Raw(part)) => part,
            other => panic!("a part is bytes: {other:?}"),
        }
    }

    /// Every frame of a channel so far, once there are `count`.
    fn frames(&self, channel: u32, count: usize) -> Vec<Value> {
        let of_channel = |all: &[(CallbackFn, usize, Body)]| -> Vec<Value> {
            all.iter()
                .filter(|(callback, _, _)| callback.0 == channel)
                .map(|(_, _, body)| match body {
                    Body::Json(text) => serde_json::from_str(text).unwrap(),
                    Body::Raw(_) => panic!("a frame is JSON"),
                })
                .collect()
        };
        let all = self.channel.0.lock().unwrap();
        let waited = self
            .channel
            .1
            .wait_timeout_while(all, HANG_DETECTOR, |all| of_channel(all).len() < count)
            .unwrap();
        assert!(!waited.1.timed_out(), "fewer than {count} frames came");
        of_channel(&waited.0)
    }
}

/// A present that panics as it is written.
struct TornBooks;

#[wire(input)]
struct TornBooksInput {}

#[derive(Clone)]
struct Torn;

impl Serialize for Torn {
    fn serialize<S: Serializer>(&self, _: S) -> Result<S::Ok, S::Error> {
        panic!("a present that cannot be written")
    }
}

impl WireOutput for Torn {}

impl Operation for TornBooks {
    const NAME: &'static str = "torn_books";
    const SUMMARY: &'static str = "Nothing: its present cannot be written.";
}

impl Stream for TornBooks {
    const NEVER_WAITS: &'static str = "it is in memory";
    type Input = TornBooksInput;
    type Snapshot = Torn;
    type Item = String;
    type Failure = NoShelf;

    fn fold(_: &mut Torn, _: String) {}
}

impl Opens<TornBooks> for Shelves {
    fn open(&self, _: TornBooksInput) -> Result<Attached<TornBooks>, NoShelf> {
        static OWNER: LazyLock<StreamOwner<TornBooks>> = LazyLock::new(|| StreamOwner::new(Torn));
        Ok(OWNER.attach())
    }
}

fn places(frames: &[Value]) -> Vec<Option<u64>> {
    frames.iter().map(|frame| frame["at"].as_u64()).collect()
}

#[test]
fn a_page_is_told_the_present_then_each_item_as_far_as_it_acknowledges() {
    let page = Page::at_a_shelf();
    page.put("Emma");
    assert_eq!(page.opens(7), Ok(json_text("null")));
    assert_eq!(
        page.frames(7, 1),
        [json!({ "kind": "snapshot", "at": 1, "body": { "titles": ["Emma"] } })]
    );
    for _ in 0..4 {
        page.put(&"x".repeat(100_000));
    }
    assert_eq!(places(&page.frames(7, 3)), [Some(1), Some(2), Some(3)]);
    assert_eq!(page.acknowledges(7, 2), Ok(json_text("true")));
    assert_eq!(
        page.frames(7, 4).len(),
        4,
        "one was acknowledged, one follows"
    );
    assert_eq!(page.acknowledges(7, 4), Ok(json_text("true")));
    assert_eq!(page.frames(7, 5)[4]["at"], 5);
}

#[test]
fn a_large_item_comes_as_a_marker_and_its_body_as_bytes() {
    let page = Page::at_a_shelf();
    page.opens(7).unwrap();
    page.frames(7, 1);
    page.acknowledges(7, 0).unwrap();
    let title = "é".repeat(200_000);
    page.put(&title);
    let size = title.len() + 2;
    assert_eq!(
        page.frames(7, 2)[1],
        json!({ "kind": "marker", "of": "item", "at": 1, "bytes": size })
    );
    let mut body = page.part(7, 1, 0);
    assert!(body.len() < size);
    body.extend(page.part(7, 1, body.len()));
    assert_eq!(serde_json::from_slice::<String>(&body).unwrap(), title);
    assert!(page.part(7, 1, size).is_empty());
    assert!(page.part(8, 1, 0).is_empty(), "no such attachment");
}

#[test]
fn an_attachment_ends_with_its_page_its_close_or_its_owner() {
    let page = Page::at_a_shelf();
    for channel in [7, 8, 9] {
        page.opens(channel).unwrap();
        page.frames(channel, 1);
    }
    page.asks(json!({ "ask": "close", "attachment": 7 }))
        .unwrap();
    assert_eq!(page.acknowledges(7, 0), Ok(json_text("false")));
    page.app.state::<PageStreams>().forget_page("another");
    assert_eq!(page.acknowledges(8, 0), Ok(json_text("true")));
    page.app.state::<PageStreams>().forget_page("main");
    assert_eq!(page.acknowledges(8, 0), Ok(json_text("false")));

    page.opens(10).unwrap();
    page.frames(10, 1);
    page.put("Emma");
    page.frames(10, 2);
    *page.app.state::<Shelves>().0.lock().unwrap() = None;
    assert_eq!(page.frames(10, 3)[2], json!({ "kind": "end" }));
    for channel in [7, 8, 9] {
        assert_eq!(page.frames(channel, 1).len(), 1, "nothing more was sent");
    }
    assert_eq!(
        page.opens(11),
        Err(json!({ "code": "no-shelf", "class": "changed", "retry": { "kind": "never" } }))
    );
}

#[test]
fn a_present_that_panics_as_it_is_written_ends_the_attachment_and_leaves_nothing_open() {
    let page = Page::at_a_shelf();
    let open = json!({ "ask": "open", "input": {}, "frames": "__CHANNEL__:7" });
    let replied = page.send("torn_books", open);
    assert!(replied.recv_timeout(HANG_DETECTOR).is_ok());
    assert_eq!(page.frames(7, 1), [json!({ "kind": "end" })]);
    assert_eq!(page.acknowledges(7, 0), Ok(json_text("false")));
}

#[test]
fn a_window_opens_no_more_than_its_share_and_one_closed_makes_room() {
    let page = Page::at_a_shelf();
    for channel in 1..=32 {
        assert_eq!(page.opens(channel), Ok(json_text("null")));
    }
    assert_eq!(
        page.opens(33),
        Err(json!({ "code": "atlas-defect", "class": "defect", "retry": { "kind": "never" } }))
    );
    assert_eq!(page.acknowledges(33, 0), Ok(json_text("false")));
    page.asks(json!({ "ask": "close", "attachment": 1 }))
        .unwrap();
    assert_eq!(page.opens(33), Ok(json_text("null")));
}

#[test]
fn an_open_without_a_channel_is_refused_as_any_wrong_input() {
    let page = Page::at_a_shelf();
    let refused =
        json!({ "code": "invalid-input", "class": "invalid", "retry": { "kind": "never" } });
    let input = json!({ "isOpen": true });
    for asked in [
        json!({ "ask": "open", "input": input }),
        json!({ "ask": "open", "input": input, "frames": 7 }),
        json!({ "ask": "part", "attachment": 7, "at": 1, "from": -1 }),
        json!({}),
    ] {
        assert_eq!(page.asks(asked), Err(refused.clone()));
    }
}
