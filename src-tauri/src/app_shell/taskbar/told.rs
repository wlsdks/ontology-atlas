//! What the two pages over the taskbar are to show, in finished words: they know no rule and no language.

use atlas_contract::Moment;
use serde::Serialize;

use super::outings::{Face, Out};
use crate::app_shell::outside_window::calls::Why;
use crate::app_shell::outside_window::said::{Length, Said, Waited, said_in, same};
use crate::app_shell::outside_window::says::Says;
use crate::app_shell::outside_window::sessions::{Session, Shown, State};
use crate::app_shell::outside_window::words::{Language, Phrase};

const TOP_HIGH: f64 = 92.0;
const ROW_HIGH: f64 = 52.0;
const ROUND_THE_ROWS: f64 = 16.0;
const FOOT_HIGH: f64 = 45.0;
/// The rest of them is scrolled to.
const ROWS_AT_ONCE: u32 = 6;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Pose {
    Waiting,
    Done,
    Failed,
    Asleep,
    Working,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OfMoru {
    pose: Pose,
    name: String,
    what: String,
    opens: String,
    leaves: String,
    has_card: bool,
    spoken: String,
}

impl OfMoru {
    pub(super) fn of(out: &Out, language: Language) -> Self {
        let says = Says::of(&out.call, out.is_long, language);
        Self {
            pose: match out.call.why {
                Why::Waits(_) => Pose::Waiting,
                Why::Failed => Pose::Failed,
                Why::Ended { .. } => Pose::Done,
            },
            spoken: says.spoken(),
            name: says.name,
            what: says.what,
            opens: says.opens,
            leaves: says.leaves,
            has_card: out.has_card,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct Row {
    /// Its terminal, which a press says back.
    id: String,
    mark: Pose,
    name: String,
    what: String,
    age: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(super) struct OfPanel {
    pose: Pose,
    title: String,
    line: String,
    /// The one that waits longest and the word to open it.
    top: Option<(String, String)>,
    rows: Vec<Row>,
    opens: String,
    quits: String,
}

impl OfPanel {
    pub(super) fn of(shown: &Shown, now: Moment, language: Language) -> Self {
        let Shown {
            waits,
            others,
            works,
            idle,
            ..
        } = shown;
        let rest = waits.iter().skip(1).chain(others).chain(works).chain(idle);
        let rows: Vec<Row> = rest.map(|one| row(one, now, language)).collect();
        let (pose, title, line) = waits.first().map_or_else(
            || {
                let (pose, line) = if let Some(last) = idle.first().filter(|_| works.is_empty()) {
                    let ago = ago(last, now);
                    (Pose::Asleep, OfTasks::LastEnded(ago).in_(language))
                } else if works.is_empty() {
                    (Pose::Asleep, OfTasks::None.in_(language))
                } else {
                    (Pose::Working, Said::Works(works.len()).in_(language))
                };
                (pose, OfTasks::Calm.in_(language), line)
            },
            |first| {
                let Row { name, what, .. } = row(first, now, language);
                (Pose::Waiting, name, what)
            },
        );
        Self {
            pose,
            title,
            line,
            top: waits
                .first()
                .map(|one| (one.agent.clone(), Said::OpenSession.in_(language))),
            rows,
            opens: Said::Open.in_(language),
            quits: Said::Quit.in_(language),
        }
    }

    /// At 100 %, as `page/panel.css` draws it.
    pub(super) fn high(&self) -> f64 {
        let rows = u32::try_from(self.rows.len()).unwrap_or(u32::MAX);
        let listed = match rows.min(ROWS_AT_ONCE) {
            0 => 0.0,
            rows => f64::from(rows).mul_add(ROW_HIGH, ROUND_THE_ROWS),
        };
        TOP_HIGH + listed + FOOT_HIGH
    }
}

fn row(one: &Session, now: Moment, language: Language) -> Row {
    let length = || ago(one, now);
    let (mark, what, age) = match one.state {
        State::Waits(wish) => {
            let waited = length().map_or(Waited::JustNow, Waited::For);
            (Pose::Waiting, Said::Waits(wish, waited), None)
        }
        State::Failed => (Pose::Failed, Said::Failed(None), Some(Said::Ago(length()))),
        State::Works => {
            let worked = length().map_or(Waited::JustNow, Waited::For);
            let what = OfTasks::Working.in_(language);
            return named(one, Pose::Working, &what, Said::Age(worked).in_(language));
        }
        _ => {
            let what = language.sentence(&Phrase::Finished.say(language));
            return named(one, Pose::Done, &what, Said::Ago(length()).in_(language));
        }
    };
    let age = age.map_or_else(String::new, |age: Said<'_>| age.in_(language));
    named(one, mark, &what.in_(language), age)
}

fn named(one: &Session, mark: Pose, what: &str, age: String) -> Row {
    let name = one.worktree.as_ref().unwrap_or(&one.project);
    Row {
        id: one.agent.clone(),
        mark,
        name: name.clone(),
        what: format!("{} · {what}", one.project),
        age,
    }
}

fn ago(one: &Session, now: Moment) -> Option<Length> {
    Length::of_ms(now.epoch_ms() - one.since_at?.epoch_ms())
}

/// The name of the icon, for whoever points at it or has it read aloud.
pub(super) fn spoken(face: Face, shown: &Shown, language: Language) -> String {
    let phrase = match face {
        Face::Waiting => Phrase::SpokenWaits {
            count: shown.waits.len(),
        },
        Face::Failed => Phrase::SpokenFailed {
            count: shown.others.len(),
        },
        Face::Working => Phrase::SpokenWorks {
            count: shown.works.len(),
        },
        Face::Done | Face::Quiet => Phrase::SpokenQuiet,
    };
    language.spoken(&phrase.say(language))
}

/// What only a panel of tasks says.
#[derive(Debug, Clone, Copy)]
enum OfTasks {
    Calm,
    None,
    LastEnded(Option<Length>),
    Working,
}

impl OfTasks {
    fn in_(self, language: Language) -> String {
        let words = match self {
            Self::Calm => same([
                "No task needs you",
                "기다리는 작업이 없어요",
                "確認待ちの作業はありません",
                "没有等你决定的任务",
            ]),
            Self::None => same([
                "Tasks you start in Atlas show here",
                "Atlas에서 시작한 작업이 여기에 보여요",
                "Atlasで始めた作業がここに表示されます",
                "在 Atlas 中开始的任务会显示在这里",
            ]),
            Self::LastEnded(None) => same([
                "The last one just finished",
                "마지막 작업이 방금 끝났어요",
                "最後の作業がたった今終わりました",
                "最近的任务刚刚完成",
            ]),
            Self::LastEnded(length) => {
                let [en, ko, ja, zh] = Said::Ago(length).words();
                [
                    format!("The last one finished {en}"),
                    format!("마지막 작업은 {ko}에 끝났어요"),
                    format!("最後の作業は{ja}に終わりました"),
                    format!("最近的任务在 {zh}完成"),
                ]
            }
            Self::Working => same(["Working", "일하는 중", "作業中", "工作中"]),
        };
        said_in(language, words)
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::*;
    use crate::app_shell::asks_of_tasks::{TaskDoing, TasksNow};
    use crate::app_shell::taskbar::outings::{Outings, Surroundings, Wants};
    use crate::app_shell::taskbar::tasks::Tasks;
    use crate::app_shell::taskbar::tasks::tests::{agent, at, request, task};

    #[test]
    fn he_says_who_it_is_what_is_the_matter_and_two_things_to_press() {
        let tasks = TasksNow {
            requests: vec![request("checkout", 1)],
            agents: vec![],
        };
        let shown = Tasks::default().shown(&tasks, |_| None, at(1));
        let (around, start) = (
            Surroundings {
                is_person_looking: false,
                is_in_sight: true,
                is_pointed_at: false,
            },
            Instant::now(),
        );
        let wants = Wants {
            for_waits: true,
            for_failures: true,
            after_work: None,
        };
        let mut outings = Outings::new(shown.clone());
        outings.hears(vec![], shown, wants, start);
        outings.goes_on(start + Duration::from_secs(30), around, wants);
        let says = OfMoru::of(outings.out().expect("he is out"), Language::Korean);
        let said = [&says.name, &says.what, &says.opens, &says.leaves].map(String::as_str);
        assert_eq!(
            said,
            ["shop · checkout", "승인을 기다려요", "열어 보기", "나중에"]
        );
        assert!(says.has_card && says.pose == Pose::Waiting);
        let icon = spoken(outings.face(), outings.shown(), Language::Korean);
        assert_eq!(icon, "Ontology Atlas, 답을 기다리는 세션 1개");
    }

    fn panel(tasks: &TasksNow, minute: i64) -> OfPanel {
        let shown = Tasks::default().shown(tasks, |id| Some(task(id)), at(1));
        OfPanel::of(&shown, at(minute), Language::Korean)
    }

    #[test]
    fn the_one_that_waits_longest_stands_on_top_and_the_others_below_in_order() {
        let tasks = TasksNow {
            requests: vec![request("checkout", 1), request("login", 2)],
            agents: vec![
                agent("footer", TaskDoing::Finished),
                agent("search", TaskDoing::Works),
                agent("prices", TaskDoing::Failed),
            ],
        };
        let panel = panel(&tasks, 3);
        assert_eq!(panel.title, "checkout");
        assert_eq!(panel.line, "shop · 2분째 승인을 기다려요");
        let names: Vec<_> = panel.rows.iter().map(|row| row.name.as_str()).collect();
        assert_eq!(names, ["login", "prices", "search", "footer"]);
        assert_eq!(panel.rows[1].what, "shop · 실패했어요");
        assert_eq!(panel.rows[2].age, "2분째");
        assert_eq!(panel.rows[3].age, "2분 전");
    }

    #[test]
    fn with_nobody_waiting_he_sleeps_and_says_when_the_last_ended() {
        let quiet = panel(&TasksNow::default(), 1);
        assert_eq!((quiet.pose, quiet.rows.len()), (Pose::Asleep, 0));
        let ended = TasksNow {
            requests: vec![],
            agents: vec![agent("footer", TaskDoing::Finished)],
        };
        let ended = panel(&ended, 11);
        assert_eq!(ended.title, "기다리는 작업이 없어요");
        assert_eq!(ended.line, "마지막 작업은 10분 전에 끝났어요");
    }

    #[test]
    fn a_long_list_is_scrolled_and_not_drawn_higher() {
        let many = |count: usize| TasksNow {
            requests: vec![],
            agents: (0..count)
                .map(|id| agent(&id.to_string(), TaskDoing::Works))
                .collect(),
        };
        let high = |count| panel(&many(count), 2).high();
        assert!(high(0) < high(1) && high(1) < high(6));
        assert!((high(6) - high(60)).abs() < f64::EPSILON);
    }
}
