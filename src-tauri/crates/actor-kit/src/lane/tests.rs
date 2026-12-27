use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::sync::{Mutex, mpsc};

use tokio::time::{advance, sleep};

use super::*;

const SECOND: Duration = Duration::from_secs(1);
const LIMIT: Duration = Duration::from_secs(5);
const PACE: Pace = Pace {
    shared_for: SECOND,
    deadline: Duration::from_secs(2),
    first_rest: Duration::from_secs(2),
    longest_rest: Duration::from_mins(1),
    kept_for: Duration::from_secs(10),
};

type Step = Box<dyn FnOnce() -> Result<usize, Why> + Send>;
/// What a read was given of the one before it.
type Follows = Option<(usize, Duration)>;

/// Answers what the test wrote, in order, and then the number of the read.
#[derive(Clone, Default)]
struct ScriptedSource(Arc<Script>);

#[derive(Default)]
struct Script {
    lacks: Mutex<Option<Why>>,
    waits_for: Mutex<Duration>,
    steps: Mutex<VecDeque<Step>>,
    reads: AtomicUsize,
    made: AtomicUsize,
    follows: Mutex<Vec<Follows>>,
}

impl Source for ScriptedSource {
    type Reading = usize;
    type Needs = ();

    async fn needs(&mut self) -> Result<(), Why> {
        let wait = *self.0.waits_for.lock().expect("waits_for");
        sleep(wait).await;
        let lacks = *self.0.lacks.lock().expect("lacks");
        lacks.map_or(Ok(()), Err)
    }

    fn read(&mut self, (): (), earlier: Option<Earlier<'_, usize>>) -> Result<usize, Why> {
        let follows = earlier.map(|earlier| (*earlier.reading, earlier.ago));
        self.0.follows.lock().expect("follows").push(follows);
        let number = self.0.reads.fetch_add(1, SeqCst) + 1;
        let step = self.0.steps.lock().expect("steps").pop_front();
        step.map_or(Ok(number), |step| step())
    }
}

impl ScriptedSource {
    fn then(&self, step: impl FnOnce() -> Result<usize, Why> + Send + 'static) {
        let mut steps = self.0.steps.lock().expect("steps");
        steps.push_back(Box::new(step));
    }

    /// Holds the next read until the test sends what it answers.
    fn then_hangs(&self) -> mpsc::Sender<usize> {
        let (ends, ended) = mpsc::channel();
        self.then(move || ended.recv().map_err(|_| Why::Refused));
        ends
    }

    fn reads(&self) -> usize {
        self.0.reads.load(SeqCst)
    }

    fn last_follows(&self) -> Follows {
        *self
            .0
            .follows
            .lock()
            .expect("follows")
            .last()
            .expect("a read")
    }

    fn lane(&self) -> Lane<usize> {
        let source = self.clone();
        Lane::start(&Handle::current(), PACE, move || {
            source.0.made.fetch_add(1, SeqCst);
            source.clone()
        })
    }
}

fn on_a_paused_clock(test: impl Future<Output = ()>) {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .start_paused(true)
        .build();
    runtime.expect("a runtime").block_on(test);
}

fn plain(known: Known<Arc<usize>>) -> Known<usize> {
    known.map(|value| *value)
}

async fn told(lane: &Lane<usize>) -> Known<usize> {
    plain(lane.ask(LIMIT).await)
}

/// Without the last ask a lane that never reads again would pass.
#[test]
fn the_asks_of_one_second_share_one_read_and_the_next_second_reads_again() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let lane = source.lane();
        let lane = Arc::new(lane);
        let at_once = [(); 3].map(|()| {
            let lane = Arc::clone(&lane);
            tokio::spawn(async move { told(&lane).await })
        });
        for ask in at_once {
            assert_eq!(ask.await.expect("it is answered"), Known::Yes(1));
        }
        for _ in 0..2 {
            advance(SECOND * 3 / 10).await;
            assert_eq!(told(&lane).await, Known::Yes(1));
        }
        assert_eq!(
            source.reads(),
            1,
            "[R-FACT-1] the asks of one second read more than once"
        );
        advance(SECOND * 4 / 10).await;
        assert_eq!(told(&lane).await, Known::Yes(2));
    });
}

/// An ask that comes at the same time as one that may share stays one for a new reading.
#[test]
fn an_ask_for_a_new_reading_is_answered_by_none_that_began_before_it() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let lane = source.lane();
        assert_eq!(told(&lane).await, Known::Yes(1));
        advance(SECOND / 10).await;
        let lane = Arc::new(lane);
        let anew = tokio::spawn({
            let lane = Arc::clone(&lane);
            async move { plain(lane.ask_anew(LIMIT).await) }
        });
        tokio::task::yield_now().await;
        assert_eq!(told(&lane).await, Known::Yes(1));
        assert_eq!(anew.await.expect("it is answered"), Known::Yes(2));
        advance(SECOND / 10).await;
        assert_eq!(told(&lane).await, Known::Yes(2));
        assert_eq!(source.reads(), 2);
        source.then(|| Err(Why::Refused));
        advance(SECOND / 10).await;
        assert_eq!(
            plain(lane.ask_anew(LIMIT).await),
            Known::AsOf(2, Why::Refused)
        );
    });
}

#[test]
fn a_miss_is_told_at_once_with_the_last_value_and_past_its_age_without_one() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let lane = source.lane();
        assert_eq!(told(&lane).await, Known::Yes(1));
        advance(SECOND).await;
        for _ in 0..4 {
            source.then(|| Err(Why::Refused));
        }
        assert_eq!(told(&lane).await, Known::AsOf(1, Why::Refused));
        let asked = Instant::now();
        assert_eq!(told(&lane).await, Known::AsOf(1, Why::Refused));
        assert_eq!((source.reads(), asked.elapsed()), (2, Duration::ZERO));
        advance(SECOND * 9).await;
        assert_eq!(
            told(&lane).await,
            Known::Unknown(Why::Refused),
            "[R-FACT-3] a value was told past its age"
        );
        assert_eq!(source.0.made.load(SeqCst), 1, "a refusal loses no source");
    });
}

#[test]
fn after_a_panic_the_next_ask_past_the_rest_answers_from_a_new_source() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let lane = source.lane();
        source.then(|| panic!("planted"));
        assert_eq!(told(&lane).await, Known::Unknown(Why::Failed));
        advance(PACE.first_rest).await;
        assert_eq!(told(&lane).await, Known::Yes(2));
        assert_eq!(source.0.made.load(SeqCst), 2);
    });
}

/// Rests of 2, 4, 8, 16, 32 and then 60 s, and back to 2 s after one good read.
#[test]
fn a_source_that_keeps_failing_is_read_ever_more_rarely_and_never_given_up() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let lane = source.lane();
        for _ in 0..14 {
            source.then(|| panic!("planted"));
        }
        for _ in 0..600 {
            told(&lane).await;
            advance(SECOND).await;
        }
        assert_eq!(
            source.reads(),
            14,
            "[R-FACT-3] the rest after a miss did not grow"
        );
        advance(PACE.longest_rest).await;
        assert_eq!(told(&lane).await, Known::Yes(15));
        advance(SECOND).await;
        source.then(|| Err(Why::Refused));
        told(&lane).await;
        advance(PACE.first_rest).await;
        assert_eq!(told(&lane).await, Known::Yes(17));
    });
}

/// The paused clock never runs on by itself while a blocking thread holds, so the test moves it.
#[test]
fn a_hung_read_is_one_miss_that_holds_no_asker_and_no_second_read_joins_it() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let ends = source.then_hangs();
        let lane = Arc::new(source.lane());
        let first = tokio::spawn({
            let lane = Arc::clone(&lane);
            async move { told(&lane).await }
        });
        while source.reads() == 0 {
            tokio::task::yield_now().await;
        }
        advance(PACE.deadline).await;
        assert_eq!(first.await.expect("told"), Known::Unknown(Why::Late));
        for _ in 0..600 {
            assert_eq!(told(&lane).await, Known::Unknown(Why::Late));
            advance(SECOND).await;
        }
        assert_eq!(
            source.reads(),
            1,
            "[R-FACT-2] a second read began behind a hung one"
        );
        ends.send(7).expect("the read waits");
        while told(&lane).await != Known::Yes(2) {
            advance(SECOND).await;
        }
    });
}

#[test]
fn when_the_lane_s_own_task_dies_what_it_told_ages_and_then_is_unknown_and_says_why() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let made = source.clone();
        let lane = Lane::start(&Handle::current(), PACE, move || {
            let earlier = made.0.made.fetch_add(1, SeqCst);
            assert_eq!(earlier, 0, "planted: the source cannot be built again");
            made.clone()
        });
        assert_eq!(told(&lane).await, Known::Yes(1));
        advance(SECOND).await;
        source.then(|| panic!("planted"));
        told(&lane).await;
        tokio::task::yield_now().await;
        assert_eq!(told(&lane).await, Known::AsOf(1, Why::Stopped));
        advance(PACE.kept_for).await;
        assert_eq!(told(&lane).await, Known::Unknown(Why::Stopped));
    });
}

#[test]
fn what_was_read_leaves_memory_once_nobody_asks_and_nothing_reads_after() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let lane = source.lane();
        let read = match lane.ask(LIMIT).await {
            Known::Yes(value) => Arc::downgrade(&value),
            other => panic!("{other:?}"),
        };
        sleep(PACE.kept_for * 9 / 10).await;
        assert!(read.upgrade().is_some());
        sleep(Duration::from_hours(1)).await;
        assert!(read.upgrade().is_none(), "it is still held");
        assert_eq!(source.reads(), 1);
    });
}

/// A rate is told by two readings; the one before is still there after a miss, and gone with the rest
/// once nobody asks.
#[test]
fn a_read_is_given_the_reading_before_it_and_how_long_ago_that_began() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let lane = source.lane();
        told(&lane).await;
        assert_eq!(source.last_follows(), None);
        advance(SECOND * 3).await;
        source.then(|| Err(Why::Refused));
        told(&lane).await;
        assert_eq!(source.last_follows(), Some((1, SECOND * 3)));
        advance(PACE.first_rest).await;
        told(&lane).await;
        assert_eq!(source.last_follows(), Some((1, SECOND * 5)));
        sleep(PACE.kept_for * 2).await;
        told(&lane).await;
        assert_eq!((source.reads(), source.last_follows()), (4, None));
    });
}

#[test]
fn how_long_ago_a_reading_began_leaves_out_the_wait_for_what_each_needs() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let lane = source.lane();
        told(&lane).await;
        sleep(SECOND * 3).await;
        *source.0.waits_for.lock().expect("waits_for") = PACE.deadline / 2;
        told(&lane).await;
        let ago = SECOND * 3 + PACE.deadline / 2;
        assert_eq!(source.last_follows(), Some((1, ago)));
    });
}

/// Whoever did not tell what a read needs rests; the lane tells why and asks again at the next ask.
#[test]
fn a_read_without_what_it_needs_does_not_begin_and_lengthens_no_rest() {
    on_a_paused_clock(async {
        let source = ScriptedSource::default();
        let lane = source.lane();
        *source.0.lacks.lock().expect("lacks") = Some(Why::Refused);
        for _ in 0..5 {
            assert_eq!(told(&lane).await, Known::Unknown(Why::Refused));
            advance(Duration::from_millis(1)).await;
        }
        *source.0.waits_for.lock().expect("waits_for") = PACE.deadline * 2;
        assert_eq!(told(&lane).await, Known::Unknown(Why::Late));
        advance(Duration::from_millis(1)).await;
        assert_eq!(source.reads(), 0);
        *source.0.lacks.lock().expect("lacks") = None;
        *source.0.waits_for.lock().expect("waits_for") = Duration::ZERO;
        source.then(|| Err(Why::Failed));
        assert_eq!(told(&lane).await, Known::Unknown(Why::Failed));
        advance(PACE.first_rest).await;
        assert_eq!(told(&lane).await, Known::Yes(2));
    });
}

/// Two asks from two threads may be noted in the other order.
#[test]
fn an_older_ask_noted_last_takes_no_newer_one_away() {
    on_a_paused_clock(async {
        let lane = ScriptedSource::default().lane();
        let older = Instant::now();
        let newer = older + SECOND * 2;
        lane.note(newer);
        lane.note(older);
        assert_eq!(lane.asks.borrow().last, newer);
    });
}
