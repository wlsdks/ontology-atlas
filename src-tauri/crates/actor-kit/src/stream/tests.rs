use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Operation, Stream, wire};
use proptest::prelude::*;
use serde_json::Value;
use tokio::runtime::Builder;
use tokio::task::{JoinHandle, yield_now};
use tokio::time::timeout;

use super::*;

mod page;

use page::Page;

const LARGE_BYTES: usize = UNACKNOWLEDGED_BYTES + 10_000;
const HANG_DETECTOR: Duration = Duration::from_secs(20);

/// Every line there is, with the text of the last one.
struct Shelf;

#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq)]
struct ShelfNow {
    books: Vec<u32>,
    last_title: String,
}

#[wire(output)]
#[derive(Debug, Clone)]
struct Book {
    number: u32,
    title: String,
}

#[wire(input)]
struct NoInput {}

impl Operation for Shelf {
    const NAME: &'static str = "shelf_books";
    const SUMMARY: &'static str = "Each book as it is put on the shelf.";
}

impl Stream for Shelf {
    const NEVER_WAITS: &'static str = "it is in memory";
    type Input = NoInput;
    type Snapshot = ShelfNow;
    type Item = Book;
    type Failure = Infallible;

    fn fold(present: &mut ShelfNow, item: Book) {
        present.books.push(item.number);
        present.last_title = item.title;
    }
}

struct Library {
    owner: StreamOwner<Shelf>,
    put: u32,
}

impl Library {
    fn new() -> Self {
        Self {
            owner: StreamOwner::new(ShelfNow::default()),
            put: 0,
        }
    }

    fn put(&mut self, title_bytes: usize) {
        self.put += 1;
        let title = format!("é\"{}", "x".repeat(title_bytes));
        let number = self.put;
        self.owner.publish(Book { number, title }).unwrap();
    }

    fn page(&self) -> Page {
        Page::of(self.owner.attach().into())
    }

    fn kept_bytes(&self) -> (usize, usize) {
        let told = lock(&self.owner.0.told);
        (told.log.kept_bytes(), told.log.kept())
    }

    fn present(&self) -> Value {
        serde_json::to_value(&*lock(&self.owner.0.told).present).unwrap()
    }
}

#[derive(Debug, Clone)]
enum Does {
    Publish(usize),
    Send,
    HandOn,
    Acknowledge,
    ReadPart,
    Reload,
}

fn title_bytes() -> impl Strategy<Value = usize> {
    prop_oneof![
        6 => 0..200_usize,
        3 => 50_000..120_000_usize,
        2 => LARGE_BYTES..2 * LARGE_BYTES,
    ]
}

fn does() -> impl Strategy<Value = Does> {
    prop_oneof![
        8 => title_bytes().prop_map(Does::Publish),
        8 => Just(Does::Send),
        8 => Just(Does::HandOn),
        6 => Just(Does::Acknowledge),
        4 => Just(Does::ReadPart),
        1 => Just(Does::Reload),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 100, failure_persistence: None, ..ProptestConfig::default() })]

    #[test]
    fn a_page_holds_what_a_fresh_attachment_is_told_whatever_the_order_of_things(
        steps in prop::collection::vec((0..2_usize, does()), 1..80),
    ) {
        let mut library = Library::new();
        let mut pages = [library.page(), library.page()];
        for (whose, step) in steps {
            let page = &mut pages[whose];
            match step {
                Does::Publish(bytes) => library.put(bytes),
                Does::Send => page.is_sent_what_fits(),
                Does::HandOn => page.hands_on_one(),
                Does::Acknowledge => page.acknowledges(),
                Does::ReadPart => page.reads_a_part(),
                Does::Reload => *page = library.page(),
            }
            for page in &pages {
                prop_assert!(page.on_way_bytes() <= UNACKNOWLEDGED_BYTES);
            }
            let (bytes, items) = library.kept_bytes();
            prop_assert!(bytes <= 4 * UNACKNOWLEDGED_BYTES || items == 1);
        }
        for page in &mut pages {
            if page.catches_up().is_err() {
                *page = library.page();
                page.catches_up().expect("a fresh attachment is told all");
            }
            prop_assert_eq!(page.shown(), library.present());
        }
    }
}

#[test]
fn a_page_that_never_acknowledges_costs_no_more_than_its_window() {
    let mut library = Library::new();
    let mut page = library.page();
    for _ in 0..1_000 {
        library.put(100_000);
        page.is_sent_what_fits();
    }
    assert!(page.on_way_bytes() <= UNACKNOWLEDGED_BYTES);
    assert!(library.kept_bytes().0 <= 4 * UNACKNOWLEDGED_BYTES);
    assert_eq!(page.held_bytes(), 0);
    page.catches_up().unwrap();
    assert_eq!(page.shown(), library.present());
    assert_eq!(page.snapshots(), 2, "one at first, one past what is kept");
}

#[test]
fn a_short_stop_goes_on_with_the_next_item_and_no_snapshot() {
    let mut library = Library::new();
    let mut page = library.page();
    for _ in 0..8 {
        library.put(100_000);
        page.is_sent_what_fits();
    }
    page.catches_up().unwrap();
    assert_eq!(page.shown(), library.present());
    assert_eq!(page.snapshots(), 1);
}

#[test]
fn a_body_over_the_window_is_marked_and_read_in_parts() {
    let mut library = Library::new();
    let mut page = library.page();
    page.catches_up().unwrap();
    library.put(3 * UNACKNOWLEDGED_BYTES);
    let marker = page.next().unwrap();
    assert_eq!(marker["kind"], "marker");
    assert_eq!(marker["of"], "item");
    assert_eq!(marker["at"], 1);
    let size = usize::try_from(marker["bytes"].as_u64().unwrap()).unwrap();
    library.put(5);
    assert!(page.next().is_none(), "the body has the window to itself");

    let whole = page.reads_body(1).unwrap();
    assert_eq!(whole.len(), size);
    assert!(page.part(1, size).is_none());
    assert!(page.part(1, size + 1).is_none());
    assert!(page.part(2, 0).is_none());
    page.acknowledges_through(1);
    assert_eq!(page.held_bytes(), 0);
    assert_eq!(page.next().unwrap()["at"], 2);
}

#[test]
fn a_marked_body_nobody_reads_is_let_go_and_one_being_read_is_kept() {
    let mut library = Library::new();
    library.put(LARGE_BYTES);
    let (mut stopped, mut reading) = (library.page(), library.page());
    for page in [&mut stopped, &mut reading] {
        assert_eq!(page.next().unwrap()["of"], "snapshot");
    }
    for _ in 0..30 {
        library.put(100_000);
        assert!(stopped.next().is_none());
        assert!(reading.next().is_none());
        assert!(reading.part(1, 0).is_some());
    }
    assert_eq!(stopped.held_bytes(), 0);
    assert!(stopped.part(1, 0).is_none(), "it attaches again");
    assert!(reading.held_bytes() > LARGE_BYTES);
}

#[test]
fn frames_are_the_json_the_page_reads() {
    let library = Library::new();
    let page = library.owner.attach().into();
    let next = || match Attachment::due(&page).unwrap() {
        Due::Frame(frame) => frame,
        Due::Nothing | Due::End => panic!("no frame"),
    };
    assert_eq!(
        next(),
        r#"{"kind":"snapshot","at":0,"body":{"books":[],"lastTitle":""}}"#
    );
    let title = "Emma".to_string();
    library.owner.publish(Book { number: 7, title }).unwrap();
    assert_eq!(
        next(),
        r#"{"kind":"item","at":1,"body":{"number":7,"title":"Emma"}}"#
    );
}

#[test]
fn a_waiting_reader_is_woken_by_an_item_an_acknowledgement_and_the_end() {
    let runtime = Builder::new_current_thread().enable_time().build().unwrap();
    runtime.block_on(async {
        let mut library = Library::new();
        let page = Arc::new(Attachment::from(library.owner.attach()));
        assert!(page.next().await.unwrap().is_some());

        let item = waits_for_the_next(&page).await;
        library.put(150_000);
        assert!(told(item).await.is_some());

        library.put(150_000);
        let item = waits_for_the_next(&page).await;
        page.acknowledge(Position::at(1));
        assert!(told(item).await.is_some());

        let ended = waits_for_the_next(&page).await;
        drop(library);
        assert!(told(ended).await.is_none());
        assert!(page.next().await.unwrap().is_none());
    });
}

type Next = JoinHandle<Result<Option<String>, serde_json::Error>>;

/// Returns once the reader sleeps.
async fn waits_for_the_next(page: &Arc<Attachment>) -> Next {
    let page = Arc::clone(page);
    let next = tokio::spawn(async move { page.next().await });
    yield_now().await;
    assert!(!next.is_finished());
    next
}

async fn told(next: Next) -> Option<String> {
    let next = timeout(HANG_DETECTOR, next).await;
    next.expect("it was woken").unwrap().unwrap()
}
