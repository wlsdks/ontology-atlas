//! Which news he brings, and when: what lasts only once it has lasted, each thing once, and no two within
//! ten minutes.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use super::{Cleared, LastRun, Moment, News, Plan, Whereabouts};
use crate::app_shell::closed_window::RunResult;
use agent_programs::plan_use::Lasts;

const BETWEEN_TWO: Duration = Duration::from_mins(10);
/// What comes back sooner is the same shortage.
const IS_GONE_AFTER: Duration = Duration::from_mins(60);
const IS_NEWS_FOR: Duration = Duration::from_mins(30);
const CLEARED_AGAIN_AFTER: Duration = Duration::from_hours(6);
const MOST_OF_A_PLAN: u32 = 95;

/// What one look found.
#[expect(clippy::struct_excessive_bools, reason = "each is read by itself")]
#[derive(Debug, Clone, Default)]
pub(super) struct Readings {
    pub(super) moment: Option<Moment>,
    pub(super) memory_runs_out: bool,
    pub(super) overheats: bool,
    pub(super) fans_race: bool,
    pub(super) processor_is_full: bool,
    /// The whole gigabytes left on a disk that is nearly full.
    pub(super) disk_runs_out: Option<u64>,
    pub(super) merges: Vec<Merge>,
    pub(super) plans: Vec<Plan>,
    pub(super) run: Option<LastRun>,
    pub(super) update: Option<String>,
    pub(super) cleared: Option<Cleared>,
}

#[derive(Debug, Clone)]
pub(super) struct Merge {
    pub(super) folder: PathBuf,
    pub(super) project: String,
    pub(super) lives: Whereabouts,
}

/// What stands until somebody does something.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
enum Lasting {
    Memory,
    Heat,
    Fans,
    Processor,
    Disk,
    Merge(PathBuf),
}

impl Lasting {
    const fn tells_after(&self) -> Duration {
        Duration::from_mins(match self {
            Self::Memory | Self::Heat | Self::Disk => 1,
            Self::Fans => 3,
            Self::Merge(_) => 5,
            Self::Processor => 10,
        })
    }

    /// One that stood as Atlas began is no news.
    const fn may_be_old(&self) -> bool {
        matches!(self, Self::Disk | Self::Merge(_))
    }
}

#[derive(Debug, Clone)]
struct Seen {
    news: News,
    first: Instant,
    last: Instant,
    is_told: bool,
}

/// A limit most of which is used.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Low {
    whose: String,
    lasts: Lasts,
    resets_at: Moment,
}

#[derive(Debug, Default)]
pub(super) struct Judge {
    looked_at: Option<Instant>,
    lasting: BTreeMap<Lasting, Seen>,
    over: Vec<(News, Instant)>,
    low: Vec<Low>,
    run: Option<String>,
    update: Option<String>,
    cleared: Option<(Cleared, Instant)>,
    told_at: Option<Instant>,
}

impl Judge {
    pub(super) fn follow(&mut self, now_known: Readings, now: Instant) {
        let before = self.looked_at.replace(now);
        self.plans(&now_known, before.is_none(), now);
        self.lasting
            .retain(|_, seen| now - seen.last < IS_GONE_AFTER);
        for (what, news) in stands(&now_known) {
            let is_old = before.is_none() && what.may_be_old();
            let seen = self.lasting.entry(what).or_insert_with(|| Seen {
                news: news.clone(),
                first: now,
                last: now,
                is_told: is_old,
            });
            if before.is_some_and(|before| seen.last < before) {
                seen.first = now;
            }
            (seen.news, seen.last) = (news, now);
        }
        self.over.retain(|(_, at)| now - *at < IS_NEWS_FOR);
        let Readings {
            run,
            update,
            cleared,
            ..
        } = now_known;
        if let Some(run) = run.filter(|run| self.run.as_ref() != Some(&run.id)) {
            self.run = Some(run.id);
            let (name, count) = (run.name, run.count);
            let news = match run.result {
                RunResult::Failed => News::RunFailed { name },
                RunResult::ToCheck => News::ToCheck { name, count },
                RunResult::ToRead => News::ToRead { name, count },
            };
            self.over.push((news, now));
        }
        if let Some(version) = update.filter(|it| self.update.as_ref() != Some(it)) {
            self.update = Some(version.clone());
            self.over.push((News::UpdateInstalled { version }, now));
        }
        // A rule on a disk that fills all day clears again and again.
        let is_new = |cleared: &Cleared| {
            self.cleared.is_none_or(|(before, at)| {
                before.ended_at != cleared.ended_at && now - at >= CLEARED_AGAIN_AFTER
            })
        };
        if let Some(cleared) = cleared.filter(|it| it.gigabytes > 0).filter(is_new) {
            self.cleared = Some((cleared, now));
            let gigabytes = cleared.gigabytes;
            self.over.push((News::Cleared { gigabytes }, now));
        }
    }

    fn plans(&mut self, known: &Readings, is_first: bool, now: Instant) {
        for plan in &known.plans {
            let whose = match &plan.account {
                Some(account) => format!("{} · {account}", plan.agent),
                None => plan.agent.to_owned(),
            };
            let windows = plan.used.iter().flat_map(|used| &used.windows);
            for window in windows.filter(|window| window.percent >= MOST_OF_A_PLAN) {
                let Some(resets_at) = window.resets_at else {
                    continue;
                };
                let low = Low {
                    whose: whose.clone(),
                    lasts: window.lasts,
                    resets_at,
                };
                if self.low.contains(&low) {
                    continue;
                }
                let is_same = |it: &Low| it.whose == low.whose && it.lasts == low.lasts;
                self.low.retain(|it| !is_same(it));
                self.low.push(low);
                if !is_first {
                    let percent = window.percent;
                    let whose = whose.clone();
                    self.over.push((News::PlanRunsOut { whose, percent }, now));
                }
            }
        }
        let Some(moment) = known.moment else {
            return;
        };
        let (anew, still): (Vec<_>, Vec<_>) = std::mem::take(&mut self.low)
            .into_iter()
            .partition(|it| it.resets_at <= moment);
        self.low = still;
        for Low { whose, .. } in anew {
            let is_free = self.low.iter().all(|it| it.whose != whose);
            let is_of_it =
                |news: &News| matches!(news, News::PlanRunsOut { whose: of, .. } if *of == whose);
            self.over.retain(|(news, _)| !is_of_it(news));
            if is_free {
                self.over.push((News::PlanStartsAnew { whose }, now));
            }
        }
    }

    /// Atlas says there what is over. What lasts is still news once they turn away.
    pub(super) fn is_seen_in_atlas(&mut self) {
        self.over.clear();
    }

    pub(super) fn next(&self, now: Instant) -> Option<News> {
        if self.told_at.is_some_and(|at| now - at < BETWEEN_TWO) {
            return None;
        }
        let lasting = self.lasting.iter().filter(|(what, seen)| {
            let stands = Some(seen.last) == self.looked_at;
            stands && !seen.is_told && seen.last - seen.first >= what.tells_after()
        });
        let news = lasting.map(|(_, seen)| &seen.news);
        let news = news.chain(self.over.iter().map(|(news, _)| news));
        news.min_by_key(|news| rank(news)).cloned()
    }

    pub(super) fn was_told(&mut self, told: &News, now: Instant) {
        self.told_at = Some(now);
        self.over.retain(|(news, _)| news != told);
        for seen in self.lasting.values_mut().filter(|seen| seen.news == *told) {
            seen.is_told = true;
        }
    }
}

fn stands(now: &Readings) -> Vec<(Lasting, News)> {
    let mut stands = vec![];
    if now.memory_runs_out {
        stands.push((Lasting::Memory, News::MemoryRunsOut));
    }
    if now.overheats {
        stands.push((Lasting::Heat, News::Overheats));
    }
    if now.fans_race {
        stands.push((Lasting::Fans, News::FansRace));
    }
    if now.processor_is_full {
        stands.push((Lasting::Processor, News::ProcessorFull));
    }
    if let Some(free_gigabytes) = now.disk_runs_out {
        stands.push((Lasting::Disk, News::DiskRunsOut { free_gigabytes }));
    }
    stands.extend(now.merges.iter().map(|merge| {
        let (project, lives) = (merge.project.clone(), merge.lives.clone());
        let news = News::MergeStopped { project, lives };
        (Lasting::Merge(merge.folder.clone()), news)
    }));
    stands
}

const fn rank(news: &News) -> u8 {
    match news {
        News::MemoryRunsOut => 0,
        News::Overheats => 1,
        News::DiskRunsOut { .. } => 2,
        News::MergeStopped { .. } => 3,
        News::PlanRunsOut { .. } => 4,
        News::RunFailed { .. } => 5,
        News::ProcessorFull => 6,
        News::FansRace => 7,
        News::ToCheck { .. } => 8,
        News::ToRead { .. } => 9,
        News::PlanStartsAnew { .. } => 10,
        News::UpdateInstalled { .. } => 11,
        News::Cleared { .. } => 12,
    }
}

#[cfg(test)]
mod tests {
    use agent_programs::plan_use::{PlanWindow, Used};

    use super::*;

    /// One look a minute, as the watch does.
    struct Desk {
        judge: Judge,
        start: Instant,
        minute: u32,
    }

    impl Desk {
        fn new() -> Self {
            Self {
                judge: Judge::default(),
                start: Instant::now(),
                minute: 0,
            }
        }

        fn now(&self) -> Instant {
            self.start + Duration::from_mins(1) * self.minute
        }

        /// The minutes at which he came, and with what.
        fn tells(&mut self, looks: u32, read: &Readings) -> Vec<(u32, News)> {
            let mut told = vec![];
            for _ in 0..looks {
                self.judge.follow(read.clone(), self.now());
                if let Some(news) = self.judge.next(self.now()) {
                    self.judge.was_told(&news, self.now());
                    told.push((self.minute, news));
                }
                self.minute += 1;
            }
            told
        }
    }

    fn short_of_memory() -> Readings {
        Readings {
            memory_runs_out: true,
            ..Readings::default()
        }
    }

    fn ran(id: &str, result: RunResult) -> Readings {
        Readings {
            run: Some(LastRun {
                id: id.into(),
                name: "Nightly".into(),
                result,
                count: 3,
            }),
            ..Readings::default()
        }
    }

    #[test]
    fn a_shortage_is_told_once_until_it_was_gone_for_an_hour() {
        let mut desk = Desk::new();
        assert_eq!(
            desk.tells(30, &short_of_memory()),
            [(1, News::MemoryRunsOut)]
        );
        desk.tells(20, &Readings::default());
        assert_eq!(desk.tells(30, &short_of_memory()), []);
        desk.tells(61, &Readings::default());
        assert_eq!(desk.tells(9, &short_of_memory()).len(), 1);
    }

    #[test]
    fn a_processor_is_told_of_only_after_ten_full_minutes_in_a_row() {
        let full = Readings {
            processor_is_full: true,
            ..Readings::default()
        };
        let mut desk = Desk::new();
        assert_eq!(desk.tells(8, &full), []);
        desk.tells(1, &Readings::default());
        assert_eq!(desk.tells(12, &full), [(19, News::ProcessorFull)]);
    }

    #[test]
    fn a_disk_that_was_full_as_atlas_began_is_no_news() {
        let full = Readings {
            disk_runs_out: Some(4),
            ..Readings::default()
        };
        assert_eq!(Desk::new().tells(30, &full), []);
        let mut desk = Desk::new();
        desk.tells(1, &Readings::default());
        assert_eq!(
            desk.tells(5, &full),
            [(2, News::DiskRunsOut { free_gigabytes: 4 })]
        );
    }

    #[test]
    fn two_at_once_come_ten_minutes_apart_the_most_pressing_first() {
        let mut both = ran("1", RunResult::ToCheck);
        both.memory_runs_out = true;
        let mut desk = Desk::new();
        desk.judge.told_at = Some(desk.start);
        let name = String::from("Nightly");
        assert_eq!(
            desk.tells(25, &both),
            [
                (10, News::MemoryRunsOut),
                (20, News::ToCheck { name, count: 3 })
            ]
        );
    }

    #[test]
    fn a_run_is_told_once_and_not_to_whoever_looks_at_atlas() {
        let failed = ran("1", RunResult::Failed);
        let mut desk = Desk::new();
        assert_eq!(desk.tells(40, &failed).len(), 1);
        desk.judge.follow(ran("2", RunResult::Failed), desk.now());
        desk.judge.is_seen_in_atlas();
        assert_eq!(desk.tells(40, &ran("2", RunResult::Failed)), []);
    }

    #[test]
    fn a_plan_is_told_of_near_its_end_and_as_it_starts_anew() {
        let at = |minute: i64| Moment::at_epoch_ms(minute * 60_000);
        let plan = |percent, minute| Readings {
            moment: at(minute),
            plans: vec![Plan {
                agent: "Claude",
                account: Some("work".into()),
                used: Some(Used {
                    windows: vec![PlanWindow {
                        percent,
                        lasts: Lasts::Hours(5),
                        resets_at: at(100),
                    }],
                    read_at: at(0).unwrap(),
                }),
            }],
            ..Readings::default()
        };
        let mut desk = Desk::new();
        assert_eq!(desk.tells(2, &plan(94, 1)), []);
        let whose = String::from("Claude · work");
        let percent = 96;
        let runs_out = News::PlanRunsOut { whose, percent };
        assert_eq!(desk.tells(20, &plan(96, 5)), [(2, runs_out)]);
        let began = Readings {
            moment: at(100),
            ..Readings::default()
        };
        let whose = String::from("Claude · work");
        assert_eq!(
            desk.tells(20, &began),
            [(22, News::PlanStartsAnew { whose })]
        );
    }
}
