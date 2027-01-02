use std::cell::Cell;
use std::sync::mpsc;
use std::thread;

use proptest::prelude::*;

use super::*;
use held_terminals::history::HELD;

const SIZE: Size = Size { cols: 80, rows: 24 };
const LARGE: Size = Size {
    cols: 300,
    rows: 100,
};

impl Drawn {
    pub(in crate::talk) fn of(history: &History, size: Size) -> Self {
        Self::by(
            Instant::now,
            Some(&agent_programs::ClaudeCode),
            history,
            size,
        )
    }

    pub(in crate::talk) fn seen<T>(&self, see: impl FnOnce(&vt100::Screen) -> T) -> Option<T> {
        let screen = self.whole()?.screen();
        catch_unwind(AssertUnwindSafe(|| see(screen))).ok()
    }
}

fn held(bytes: &[u8]) -> History {
    let mut history = History::default();
    for piece in bytes.chunks(HELD) {
        history.add(piece);
    }
    history
}

thread_local! {
    static LOOKS: Cell<u32> = const { Cell::new(0) };
}

/// Goes on by a millisecond at each look, so that what is read is counted in pieces.
fn planted() -> Instant {
    static BEGUN: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    let looks = LOOKS.get();
    LOOKS.set(looks + 1);
    *BEGUN.get_or_init(Instant::now) + Duration::from_millis(looks.into())
}

/// The reader of the screen faults at these.
fn faults() -> [Vec<u8>; 2] {
    let letters = "x".repeat(79);
    let picture = format!(
        "\x1b[24;1H{letters}❤\u{fe0f}\n\x1b[1A\x1b[1A\r{}",
        "y".repeat(80)
    );
    let split = "한글❤\u{fe0f}한❤\u{fe0f}".repeat(40);
    [picture.into_bytes(), split.into_bytes()]
}

#[test]
fn a_letter_drawn_as_a_picture_faults_nobody() {
    for bytes in faults() {
        let history = held(&bytes);
        for size in [
            SIZE,
            Size {
                cols: 120,
                rows: 24,
            },
            Size { cols: 80, rows: 2 },
        ] {
            let mut drawn = Drawn::of(&history, size);
            drawn.read(READ_WITHIN);
            assert!(drawn.whole().is_some(), "{size:?}");
        }
    }
}

#[test]
fn a_fault_of_the_reader_is_an_answer_and_ends_nothing() {
    let mut drawn = Drawn::of(&held(b"\x1b[?2004h"), SIZE);
    drawn.read(READ_WITHIN);
    assert!(drawn.takes_pastes());
    assert!(drawn.seen(|_| -> () { panic!("planted") }).is_none());
    drawn.take(&held(b"more than was held"), SIZE);
    drawn.clock = || panic!("planted");
    drawn.read(READ_WITHIN);
    drawn.clock = Instant::now;
    drawn.read(READ_WITHIN);
    assert_eq!(drawn.look(), Look::NotFound);
    assert!(!drawn.takes_pastes());
}

#[test]
fn reading_ends_when_its_time_is_over_and_goes_on_from_there() {
    let bytes = b"\x1b[65535b\x1bc\x1b[2J".repeat(2_000);
    let mut drawn = Drawn::by(
        planted,
        Some(&agent_programs::ClaudeCode),
        &held(&bytes),
        LARGE,
    );
    let all = drawn.unread.len();
    drawn.read(CAUGHT_UP_WITHIN);
    assert!(drawn.read <= 10 * PIECE, "{}", drawn.read);
    assert_eq!(drawn.look(), Look::NotFound);
    let mut turns = 0;
    while drawn.whole().is_none() {
        drawn.read(READ_WITHIN);
        turns += 1;
        assert!(turns <= all / (99 * PIECE) + 1);
    }
}

/// So that what one piece costs has a bound that is no promise of the clock's.
#[test]
fn nothing_is_repeated_further_than_the_screen_goes() {
    let strained = |text: &str| {
        let mut strainer = Strainer::default();
        let bytes: Vec<u8> = text
            .bytes()
            .flat_map(|byte| strainer.strain(&[byte]))
            .collect();
        String::from_utf8(bytes).unwrap()
    };
    for (sequence, becomes) in [
        ("\x1b[65535b", "\x1b[999b"),
        ("\x1b[0000005b", "\x1b[0000005b"),
        ("\x1b[4294967297;12345H", "\x1b[999;999H"),
        ("\x1b[38;5;42m", "\x1b[38;5;42m"),
        ("\x1b[?2004h", "\x1b[?2004h"),
        ("\x1b[9\r999T", "\r\x1b[999T"),
        ("\x1b[99\x1b[2J", "\x1b[2J"),
        ("\x1b[99\x18a", "\x18a"),
        ("a\x1bcb", "a\x1bcb"),
        ("❤\u{fe0f}한\u{fe0e}", "❤한\u{fe0e}"),
    ] {
        assert_eq!(strained(sequence), becomes, "{sequence:?}");
    }
    let long = format!("\x1b[{}Hx", "1;".repeat(100));
    assert_eq!(strained(&long), "x");
    let huge = Size {
        cols: 1000,
        rows: 2,
    };
    for size in [
        huge,
        Size {
            cols: 900,
            rows: 900,
        },
    ] {
        let mut drawn = Drawn::of(&held(b"x"), size);
        drawn.read(READ_WITHIN);
        assert_eq!(drawn.look(), Look::NotFound);
    }
}

/// A reader that hangs in its work holds no lock that a key of the person's waits for.
#[test]
fn a_key_passes_while_a_megabyte_is_read() {
    use std::sync::{Arc, Mutex, OnceLock};

    use crate::carrier::Carried;
    use crate::talk::Hand;

    type ReadsAndGoesOn = (Mutex<mpsc::Sender<()>>, Mutex<mpsc::Receiver<()>>);
    static STANDS: OnceLock<ReadsAndGoesOn> = OnceLock::new();
    fn stands_still() -> Instant {
        let (reads, goes_on) = STANDS.get().unwrap();
        reads.lock().unwrap().send(()).unwrap();
        let _ = goes_on.lock().unwrap().recv();
        Instant::now()
    }
    let (reads, is_read) = mpsc::channel();
    let (goes_on, waits) = mpsc::channel();
    assert!(STANDS.set((Mutex::new(reads), Mutex::new(waits))).is_ok());

    let (carried, _listener) = Carried::new(None).unwrap();
    let hostile = b"\x1b[65535b\x1b[2J".repeat(HELD / 13);
    carried.change(|flow| flow.drew(&hostile));
    let (carried, size) = (Arc::new(carried), Mutex::new(LARGE));
    let nobody = std::sync::Weak::new();
    thread::scope(|scope| {
        let hand = Hand {
            program: Some(&agent_programs::ClaudeCode),
            carried: &carried,
            terminal: &nobody,
            size: &size,
        };
        scope.spawn(move || hand.drawn_by(stands_still));
        is_read.recv().unwrap();
        let typed = carried.change(|flow| flow.type_in("a key"));
        assert!(typed.is_ok());
        drop(goes_on);
    });
    assert_eq!(carried.flow().input(), b"a key");
}

proptest! {
    #[test]
    fn whatever_is_drawn_and_however_it_is_cut_and_resized_it_is_read(
        text in "(\\x1b\\[[0-9;?]{0,6}[A-Za-z`@]|[가-힣a-z ─❯❤☀\u{fe0f}\u{200d}\r\n]|\\x1b\\[[0-9]{1,5}b|\\x1b[78MDEc]){0,160}",
        turns in proptest::collection::vec((0_usize..900, 1_u16..60, 1_u16..14), 1..6),
    ) {
        let bytes = text.as_bytes();
        let mut history = History::default();
        let mut turns = turns;
        turns.sort_unstable();
        let mut size = Size { cols: 80, rows: 24 };
        let mut drawn = Drawn::of(&history, size);
        let mut from = 0;
        for (cut, cols, rows) in turns.into_iter().chain([(bytes.len(), 33, 7)]) {
            let to = cut.min(bytes.len()).max(from);
            history.add(&bytes[from..to]);
            from = to;
            drawn.take(&history, size);
            drawn.read(Duration::from_secs(20));
            prop_assert!(drawn.whole().is_some());
            size = Size { cols, rows };
            drawn.take(&history, size);
            drawn.read(Duration::from_secs(20));
            prop_assert!(drawn.whole().is_some());
        }
        let mut anew = Drawn::of(&history, size);
        anew.read(Duration::from_secs(20));
        prop_assert_eq!(anew.look(), drawn.look());
    }
}
