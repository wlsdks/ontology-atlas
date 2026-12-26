use std::convert::Infallible;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::time::Duration;

use atlas_contract::{Operation, PageType, Stream, WireOutput, wire};
use proptest::prelude::*;
use serde::{Serialize, Serializer};
use serde_json::Value;
use tokio::runtime::Builder;
use tokio::task::{JoinHandle, yield_now};
use tokio::time::timeout;

use super::*;

mod page;

use page::Page;

const LARGE_BYTES: usize = UNACKNOWLEDGED_BYTES + 10_000;
/// A title no fold takes.
const PANICS: &str = "panics";
const HANG_DETECTOR: Duration = Duration::from_secs(20);

/// Every line there is, with the text of the last one.
struct Shelf;

#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq)]
struct ShelfNow {
    books: Vec<u32>,
    last_title: Title,
}

#[derive(Debug, Clone, PartialEq, PageType)]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs", type = "string")]
enum Title {
    Read(String),
    Panics,
}

impl Default for Title {
    fn default() -> Self {
        Self::Read(String::new())
    }
}

impl Serialize for Title {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Read(title) => serializer.serialize_str(title),
            Self::Panics => panic!("a present that cannot be written"),
        }
    }
}

impl WireOutput for Title {}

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
        assert_ne!(item.title, PANICS, "a fold broke off halfway");
        present.last_title = Title::Read(item.title);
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
            page.catches_up();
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
    page.catches_up();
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
    page.catches_up();
    assert_eq!(page.shown(), library.present());
    assert_eq!(page.snapshots(), 1);
}

#[test]
fn a_body_over_the_window_is_marked_and_read_in_parts() {
    let mut library = Library::new();
    let mut page = library.page();
    page.catches_up();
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
fn what_was_published_before_the_owner_goes_is_told_before_the_end() {
    for last in [5, LARGE_BYTES] {
        let mut library = Library::new();
        let (mut page, mut unread) = (library.page(), library.page());
        page.catches_up();
        library.put(5);
        library.put(last);
        let present = library.present();
        drop(library);
        for page in [&mut page, &mut unread] {
            page.catches_up();
            assert_eq!(page.shown(), present);
            assert!(page.is_ended());
        }
    }
}

#[test]
fn the_end_waits_for_a_body_being_read() {
    let mut library = Library::new();
    let mut page = library.page();
    page.catches_up();
    library.put(LARGE_BYTES);
    drop(library);
    assert_eq!(page.next().unwrap()["kind"], "marker");
    assert!(page.next().is_none() && !page.is_ended());
    page.catches_up();
    assert!(page.is_ended());
}

#[test]
fn a_fold_that_panics_ends_the_stream_and_its_half_present_is_never_told() {
    let mut library = Library::new();
    let mut page = library.page();
    page.catches_up();
    library.put(5);
    let title = PANICS.to_string();
    let publish = || library.owner.publish(Book { number: 2, title });
    assert!(catch_unwind(AssertUnwindSafe(publish)).is_err());
    assert!(page.is_ended() && page.next().is_none());
    assert!(library.page().is_ended());
    let title = String::new();
    let refused = library.owner.publish(Book { number: 3, title });
    assert!(matches!(refused, Err(Unpublished::Ended)));
}

#[test]
fn a_present_that_panics_as_it_is_written_is_an_error_to_its_reader() {
    let owner = StreamOwner::<Shelf>::new(ShelfNow {
        last_title: Title::Panics,
        ..ShelfNow::default()
    });
    let page: Attachment = owner.attach().into();
    assert!(matches!(page.due(), Err(Unwritten::Panicked)));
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
        let title = PANICS.to_string();
        let publish = || library.owner.publish(Book { number: 0, title });
        assert!(catch_unwind(AssertUnwindSafe(publish)).is_err());
        assert!(told(ended).await.is_none());
        assert!(page.next().await.unwrap().is_none());
    });
}

type Next = JoinHandle<Result<Option<String>, Unwritten>>;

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

#[test]
fn what_is_forgotten_is_in_no_item_and_who_is_behind_is_told_the_present() {
    let mut library = Library::new();
    let at_the_end = library.owner.attach();
    let behind = library.owner.attach();
    let next = |attached: &Attached<Shelf>| {
        let runtime = Builder::new_current_thread().build().unwrap();
        let frame = runtime.block_on(attached.0.next()).unwrap().unwrap();
        serde_json::from_str::<Value>(&frame).unwrap()
    };
    next(&at_the_end);
    next(&behind);
    library.put(1_000);
    assert_eq!(next(&at_the_end)["kind"], "item");
    let title = "short".to_owned();
    let book = Book { number: 2, title };
    library.owner.publish_and_forget(book).unwrap();
    assert!(library.kept_bytes().0 < 100);
    assert_eq!(next(&at_the_end)["kind"], "item");
    behind.0.acknowledge(Position::at(0));
    let now = next(&behind);
    assert_eq!((&now["kind"], &now["at"]), (&"snapshot".into(), &2.into()));
    assert_eq!(now["body"], library.present());
}

#[test]
fn a_follower_gets_the_present_once_for_each_change_and_hears_of_the_end() {
    let pool = Builder::new_current_thread().enable_time().build().unwrap();
    pool.block_on(async {
        let mut library = Library::new();
        let mut follower = library.owner.follow();
        assert_eq!(follower.next().await.unwrap().books, Vec::<u32>::new());
        library.put(1);
        library.put(1);
        assert_eq!(follower.next().await.unwrap().books, [1, 2]);
        // An acknowledgement of a page wakes every reader and changes nothing.
        library.owner.0.changed.send_replace(());
        let waits = timeout(Duration::from_millis(50), follower.next()).await;
        assert!(waits.is_err());
        drop(library);
        assert!(follower.next().await.is_none());
    });
}
