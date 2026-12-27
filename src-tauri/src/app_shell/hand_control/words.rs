//! What the control says, in every language of the app.

use super::timing::Now;
use crate::app_shell::tray::{Language, on_one_line};
use crate::hand_control::{Act, App, Did, Shows, Step, Waits};

/// As the person knows the one agent that is handed the hand.
const AGENT: &str = "Claude";

/// A line of which one word comes from an app or an agent. When it is too long that word is cut and the rest
/// stays, so who did what is always said.
pub(super) struct Line {
    word: String,
    around: Box<dyn Fn(&str) -> String>,
    /// Said where the whole does not fit, so that more of the word is left.
    shorter: Option<Box<Self>>,
}

impl Line {
    fn fixed(words: &str) -> Self {
        let words = words.to_owned();
        Self {
            word: String::new(),
            around: Box::new(move |_| words.clone()),
            shorter: None,
        }
    }

    fn holding(word: &str, around: impl Fn(&str) -> String + 'static) -> Self {
        Self {
            word: on_one_line(word),
            around: Box::new(around),
            shorter: None,
        }
    }

    fn or_shorter(self, shorter: Self) -> Self {
        Self {
            shorter: Some(Box::new(shorter)),
            ..self
        }
    }

    pub(super) fn whole(&self) -> String {
        (self.around)(&self.word)
    }

    /// As much of it as `fits`.
    pub(super) fn cut(&self, fits: impl Fn(&str) -> bool) -> String {
        let whole = self.whole();
        if fits(&whole) {
            return whole;
        }
        if let Some(shorter) = &self.shorter {
            return shorter.cut(fits);
        }
        longest(&self.word, |kept| (self.around)(kept), &fits)
            // The letters of an older macOS are wider, so that even the words around may not fit.
            .or_else(|| longest(&whole, str::to_owned, &fits))
            .unwrap_or_default()
    }
}

/// As much of `text` as leaves what is said with it short enough; none where not even its first letter does.
fn longest(
    text: &str,
    says: impl Fn(&str) -> String,
    fits: impl Fn(&str) -> bool,
) -> Option<String> {
    let ends: Vec<usize> = text.char_indices().map(|(at, _)| at).collect();
    let cut = |end: usize| {
        let kept = text.get(..end).unwrap_or_default();
        says(&format!("{}…", kept.trim_end()))
    };
    let fitting = ends.partition_point(|end| fits(&cut(*end)));
    let end = ends.get(fitting.checked_sub(1)?)?;
    Some(cut(*end))
}

pub(super) struct Said {
    pub(super) first: Line,
    pub(super) second: Option<Line>,
}

pub(super) fn said(shows: &Shows, now: Now, language: Language) -> Said {
    let fixed = |phrase: Phrase| Line::fixed(phrase.in_(language));
    let (first, second) = match shows {
        Shows::AtRest => (fixed(Phrase::Control), None),
        // First, since it alone says what the next start may bring.
        Shows::Off { is_kept, .. } if *is_kept == Some(false) || now.is_late => {
            (fixed(Phrase::Off), Some(fixed(Phrase::NotKept)))
        }
        Shows::Off {
            did_not_turn_on: true,
            ..
        } => (fixed(Phrase::Off), Some(fixed(Phrase::NotTurnedOn))),
        Shows::Off { stopped: None, .. } => (fixed(Phrase::Off), None),
        Shows::Off {
            stopped: Some((app, did)),
            ..
        } => (fixed(Phrase::Off), Some(got_as_far(app, did, language))),
        Shows::Works {
            app, others, did, ..
        } => {
            let first = if others.is_empty() {
                works_in(app, language)
            } else {
                Line::fixed(&several(others.len() + 1, language))
            };
            let second = match now.quiet_s {
                Some(seconds) => Line::fixed(&acted_ago(seconds, language)),
                None if !others.is_empty() => names(app, others, language),
                None => does(did, language),
            };
            (first, Some(second))
        }
        Shows::Stops { app } => (
            fixed(Phrase::Stopping),
            Some(Line::holding(&app.name, str::to_owned)),
        ),
        Shows::WaitsForFront { app } => {
            let you_use = about(app, language, |app, object, language| match language {
                Language::English => format!("You are using {app}"),
                Language::Korean => format!("{app}{object} 쓰고 계셔서"),
                Language::Japanese => format!("{app}を使用中のため"),
                Language::Chinese => format!("你正在使用 {app}"),
            });
            (fixed(Phrase::Paused), Some(you_use))
        }
        Shows::Asks { app, .. } => {
            let may_it = about(app, language, |app, object, language| match language {
                Language::English => format!("Let it use {app}?"),
                Language::Korean => format!("{app}{object} 써도 될까요?"),
                Language::Japanese => format!("{app}を使わせますか？"),
                Language::Chinese => format!("允许使用 {app} 吗？"),
            });
            (fixed(Phrase::WaitsForYou), Some(may_it))
        }
        Shows::NeedsPermission { .. } => {
            let phrase = if now.is_guide_open {
                Phrase::AllowThere
            } else {
                Phrase::NeedsPermission
            };
            (fixed(phrase), None)
        }
    };
    Said { first, second }
}

/// What waits for the person beside an agent at work: the dot on the icon, for whoever does not see it.
pub(super) fn waits_beside(shows: &Shows, language: Language) -> Option<&'static str> {
    let Shows::Works { waits, .. } = shows else {
        return None;
    };
    let phrase = match (*waits)? {
        Waits::Answer => Phrase::WaitsForYou,
        Waits::Permission => Phrase::NeedsPermission,
    };
    Some(phrase.in_(language))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Phrase {
    Control,
    Off,
    NotKept,
    NotTurnedOn,
    TurnOff,
    StopsAll,
    Stopping,
    Paused,
    WaitsForYou,
    NeedsPermission,
    AllowThere,
    Allow,
    LastUnknown,
    OpensTalk,
}

impl Phrase {
    pub(super) const fn in_(self, language: Language) -> &'static str {
        let [english, korean, japanese, chinese] = match self {
            Self::Control => ["Mac control", "Mac 제어", "Macの操作", "Mac 控制"],
            Self::Off => [
                "Mac control off",
                "Mac 제어 꺼짐",
                "Macの操作はオフ",
                "Mac 控制已关闭",
            ],
            Self::NotKept => [
                "Not saved, may be on next time",
                "꺼진 상태를 저장하지 못했어요",
                "オフの状態を保存できませんでした",
                "未能保存关闭状态",
            ],
            Self::NotTurnedOn => [
                "It could not be turned on",
                "켜지 못했어요",
                "オンにできませんでした",
                "未能打开",
            ],
            Self::TurnOff => ["Turn control off", "제어 끄기", "操作をオフ", "关闭控制"],
            Self::StopsAll => [
                "Every agent stops at once and stays off until you turn it on",
                "모든 에이전트가 바로 멈추고, 다시 켤 때까지 꺼져 있어요",
                "すべてのエージェントがすぐに止まり、もう一度オンにするまで止まったままです",
                "所有智能体会立即停止，直到你重新打开",
            ],
            Self::Stopping => ["Stopping", "멈추는 중", "停止中", "正在停止"],
            Self::Paused => ["Paused", "잠시 멈췄어요", "一時停止中", "已暂停"],
            Self::WaitsForYou => [
                "Waiting for you",
                "내 답을 기다려요",
                "回答を待っています",
                "正在等你回答",
            ],
            Self::NeedsPermission => [
                "macOS must allow it",
                "macOS 허락이 필요해요",
                "macOSの許可が必要です",
                "需要 macOS 允许",
            ],
            Self::AllowThere => [
                "Allow it in System Settings",
                "시스템 설정에서 허락해 주세요",
                "システム設定で許可してください",
                "请在系统设置中允许",
            ],
            Self::Allow => ["Allow", "허락하기", "許可する", "去允许"],
            Self::LastUnknown => [
                "Last action unknown",
                "마지막 동작은 확인하지 못했어요",
                "最後の操作は確認できません",
                "无法确认最后一步操作",
            ],
            Self::OpensTalk => [
                "Opens the conversation that asks",
                "물어본 대화를 열어요",
                "尋ねている会話を開きます",
                "打开提问的对话",
            ],
        };
        match language {
            Language::English => english,
            Language::Korean => korean,
            Language::Japanese => japanese,
            Language::Chinese => chinese,
        }
    }
}

/// A line about an app. In Korean its particle for an object comes with it, and the word for an app after a
/// name in another script, since nobody can tell from its letters how that is read.
fn about(app: &App, language: Language, says: fn(&str, &str, Language) -> String) -> Line {
    let read = on_one_line(&app.name);
    let ends_in_korean = read.chars().last().is_some_and(is_syllable);
    let is_named_app = ends_in_korean || read.ends_with("App") || read.ends_with(" app");
    let object = object(if ends_in_korean { &read } else { "앱" });
    Line::holding(&app.name, move |app| {
        if language == Language::Korean && !is_named_app {
            says(&format!("{app} 앱"), object, language)
        } else {
            says(app, object, language)
        }
    })
}

fn works_in(app: &App, language: Language) -> Line {
    about(app, language, |app, _, language| match language {
        Language::English => format!("Working in {app}"),
        Language::Korean => format!("{app}에서 작업 중"),
        Language::Japanese => format!("{app}で作業中"),
        Language::Chinese => format!("正在 {app} 中工作"),
    })
}

fn several(count: usize, language: Language) -> String {
    match language {
        Language::English => format!("Working in {count} apps"),
        Language::Korean => format!("앱 {count}개에서 작업 중"),
        Language::Japanese => format!("{count}個のアプリで作業中"),
        Language::Chinese => format!("正在 {count} 个应用中工作"),
    }
}

fn names(app: &App, others: &[App], language: Language) -> Line {
    let between = match language {
        Language::English | Language::Korean => ", ",
        Language::Japanese | Language::Chinese => "、",
    };
    let names = std::iter::once(app).chain(others);
    let names: Vec<&str> = names.map(|app| app.name.as_str()).collect();
    Line::holding(&names.join(between), str::to_owned)
}

fn does(did: &Did, language: Language) -> Line {
    let Step { act, on } = match did {
        Did::Nothing => {
            return Line::fixed(match language {
                Language::English => "Claude is looking",
                Language::Korean => "Claude가 화면을 보고 있어요",
                Language::Japanese => "Claudeが画面を見ています",
                Language::Chinese => "Claude 正在查看屏幕",
            });
        }
        Did::CannotTell => return Line::fixed(Phrase::LastUnknown.in_(language)),
        Did::UnderWay(step) => return is_doing(step, language),
        Did::Step(step) => step,
    };
    let (act, object) = (*act, object(&on_one_line(on)));
    let whole = Line::holding(on, move |on| match language {
        Language::English => {
            let did = match act {
                Act::Open => "opened",
                Act::Press => "pressed",
                Act::Write => "wrote",
                Act::Set => "changed",
                Act::Menu => "pressed menu",
                Act::Key => return format!("{AGENT} pressed the {on} key"),
            };
            format!("{AGENT} {did} “{on}”")
        }
        Language::Korean => match act {
            Act::Open => format!("{AGENT}가 ‘{on}’ 앱을 열었어요"),
            Act::Press => format!("{AGENT}가 ‘{on}’{object} 눌렀어요"),
            Act::Write => format!("{AGENT}가 ‘{on}’{object} 적었어요"),
            Act::Set => format!("{AGENT}가 ‘{on}’{object} 바꿨어요"),
            Act::Menu => format!("{AGENT}가 메뉴 ‘{on}’{object} 눌렀어요"),
            Act::Key => format!("{AGENT}가 {on} 키를 눌렀어요"),
        },
        Language::Japanese => match act {
            Act::Open => format!("{AGENT}が「{on}」を開きました"),
            Act::Press => format!("{AGENT}が「{on}」を押しました"),
            Act::Write => format!("{AGENT}が「{on}」を入力しました"),
            Act::Set => format!("{AGENT}が「{on}」を変えました"),
            Act::Menu => format!("{AGENT}がメニュー「{on}」を押しました"),
            Act::Key => format!("{AGENT}が{on}キーを押しました"),
        },
        Language::Chinese => match act {
            Act::Open => format!("{AGENT} 打开了“{on}”"),
            Act::Press => format!("{AGENT} 点按了“{on}”"),
            Act::Write => format!("{AGENT} 写入了“{on}”"),
            Act::Set => format!("{AGENT} 更改了“{on}”"),
            Act::Menu => format!("{AGENT} 点按了菜单“{on}”"),
            Act::Key => format!("{AGENT} 按了 {on} 键"),
        },
    });
    if language != Language::Japanese {
        return whole;
    }
    whole.or_shorter(Line::holding(on, move |on| match act {
        Act::Open => format!("「{on}」を開きました"),
        Act::Press => format!("「{on}」を押しました"),
        Act::Write => format!("「{on}」を入力しました"),
        Act::Set => format!("「{on}」を変えました"),
        Act::Menu => format!("メニュー「{on}」を押しました"),
        Act::Key => format!("{on}キーを押しました"),
    }))
}

/// An act the helper has, before anybody knows what became of it.
fn is_doing(Step { act, on }: &Step, language: Language) -> Line {
    let (act, object) = (*act, object(&on_one_line(on)));
    let whole = Line::holding(on, move |on| match language {
        Language::English => {
            let does = match act {
                Act::Open => "opening",
                Act::Press => "pressing",
                Act::Write => "writing",
                Act::Set => "changing",
                Act::Menu => "pressing menu",
                Act::Key => return format!("{AGENT} is pressing the {on} key"),
            };
            format!("{AGENT} is {does} “{on}”")
        }
        Language::Korean => match act {
            Act::Open => format!("{AGENT}가 ‘{on}’ 앱을 여는 중"),
            Act::Press => format!("{AGENT}가 ‘{on}’{object} 누르는 중"),
            Act::Write => format!("{AGENT}가 ‘{on}’{object} 적는 중"),
            Act::Set => format!("{AGENT}가 ‘{on}’{object} 바꾸는 중"),
            Act::Menu => format!("{AGENT}가 메뉴 ‘{on}’{object} 누르는 중"),
            Act::Key => format!("{AGENT}가 {on} 키를 누르는 중"),
        },
        Language::Japanese => match act {
            Act::Open => format!("{AGENT}が「{on}」を開いています"),
            Act::Press => format!("{AGENT}が「{on}」を押しています"),
            Act::Write => format!("{AGENT}が「{on}」を入力しています"),
            Act::Set => format!("{AGENT}が「{on}」を変えています"),
            Act::Menu => format!("{AGENT}がメニュー「{on}」を押しています"),
            Act::Key => format!("{AGENT}が{on}キーを押しています"),
        },
        Language::Chinese => match act {
            Act::Open => format!("{AGENT} 正在打开“{on}”"),
            Act::Press => format!("{AGENT} 正在点按“{on}”"),
            Act::Write => format!("{AGENT} 正在写入“{on}”"),
            Act::Set => format!("{AGENT} 正在更改“{on}”"),
            Act::Menu => format!("{AGENT} 正在点按菜单“{on}”"),
            Act::Key => format!("{AGENT} 正在按 {on} 键"),
        },
    });
    let shorter: fn(Act, &str) -> String = match language {
        Language::English => |act, on| match act {
            Act::Open => format!("Opening “{on}”"),
            Act::Press => format!("Pressing “{on}”"),
            Act::Write => format!("Writing “{on}”"),
            Act::Set => format!("Changing “{on}”"),
            Act::Menu => format!("Pressing menu “{on}”"),
            Act::Key => format!("Pressing the {on} key"),
        },
        Language::Japanese => |act, on| match act {
            Act::Open => format!("「{on}」を開いています"),
            Act::Press => format!("「{on}」を押しています"),
            Act::Write => format!("「{on}」を入力しています"),
            Act::Set => format!("「{on}」を変えています"),
            Act::Menu => format!("メニュー「{on}」を押しています"),
            Act::Key => format!("{on}キーを押しています"),
        },
        // Short enough with the agent's name.
        Language::Korean | Language::Chinese => return whole,
    };
    whole.or_shorter(Line::holding(on, move |on| shorter(act, on)))
}

/// What was done last before it was turned off. The app stands beside it as its icon, so in Korean alone,
/// where there is room, it is named too.
fn got_as_far(app: &App, did: &Did, language: Language) -> Line {
    let Step { act, on } = match did {
        Did::Nothing => {
            return about(app, language, |app, _, language| match language {
                Language::English => format!("Only looked at {app}"),
                Language::Korean => format!("{app}에서 읽기만 했어요"),
                Language::Japanese => format!("{app}を見ただけです"),
                Language::Chinese => format!("只查看了 {app}"),
            });
        }
        Did::CannotTell | Did::UnderWay(_) => {
            return Line::fixed(Phrase::LastUnknown.in_(language));
        }
        Did::Step(step) => step,
    };
    let act = *act;
    let there = about(app, Language::Korean, |app, _, _| app.to_owned()).whole();
    Line::holding(on, move |on| match language {
        Language::English => match act {
            Act::Open => format!("Opened “{on}” last"),
            Act::Press => format!("Pressed “{on}” last"),
            Act::Write => format!("Wrote “{on}” last"),
            Act::Set => format!("Changed “{on}” last"),
            Act::Menu => format!("Pressed menu “{on}” last"),
            Act::Key => format!("Pressed the {on} key last"),
        },
        Language::Korean => match act {
            Act::Open => format!("‘{on}’ 앱까지 열었어요"),
            Act::Press => format!("{there}에서 ‘{on}’까지 눌렀어요"),
            Act::Write => format!("{there}에서 ‘{on}’까지 적었어요"),
            Act::Set => format!("{there}에서 ‘{on}’까지 바꿨어요"),
            Act::Menu => format!("{there}에서 메뉴 ‘{on}’까지 눌렀어요"),
            Act::Key => format!("{there}에서 {on} 키까지 눌렀어요"),
        },
        Language::Japanese => match act {
            Act::Open => format!("最後に「{on}」を開きました"),
            Act::Press => format!("最後に「{on}」を押しました"),
            Act::Write => format!("最後に「{on}」を入力しました"),
            Act::Set => format!("最後に「{on}」を変えました"),
            Act::Menu => format!("最後にメニュー「{on}」を押しました"),
            Act::Key => format!("最後に{on}キーを押しました"),
        },
        Language::Chinese => match act {
            Act::Open => format!("最后打开了“{on}”"),
            Act::Press => format!("最后点按了“{on}”"),
            Act::Write => format!("最后写入了“{on}”"),
            Act::Set => format!("最后更改了“{on}”"),
            Act::Menu => format!("最后点按了菜单“{on}”"),
            Act::Key => format!("最后按了 {on} 键"),
        },
    })
}

fn acted_ago(seconds: u64, language: Language) -> String {
    let (count, [english, korean, japanese, chinese]) = match seconds {
        0..60 => (seconds, ["s", "초", "秒", "秒"]),
        60..3600 => (seconds / 60, ["m", "분", "分", "分钟"]),
        _ => (seconds / 3600, ["h", "시간", "時間", "小时"]),
    };
    match language {
        Language::English => format!("Last action {count}{english} ago"),
        Language::Korean => format!("마지막 동작 {count}{korean} 전"),
        Language::Japanese => format!("最後の操作は{count}{japanese}前"),
        Language::Chinese => format!("上次操作在 {count} {chinese}前"),
    }
}

const fn is_syllable(letter: char) -> bool {
    matches!(letter, '\u{AC00}'..='\u{D7A3}')
}

/// The Korean particle for an object, as `src/shared/lib/locale-text/ko-josa.ts` chooses it: by the last
/// letter or by how a digit is read aloud, and both where neither tells.
fn object(word: &str) -> &'static str {
    match word.trim_end().chars().last() {
        Some(last) if is_syllable(last) => {
            let has_final = !(u32::from(last) - 0xAC00).is_multiple_of(28);
            if has_final { "을" } else { "를" }
        }
        Some('0' | '1' | '3' | '6' | '7' | '8') => "을",
        Some('2' | '4' | '5' | '9') => "를",
        _ => "을(를)",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_particle_follows_how_the_word_is_read() {
        let of = |word| object(word);
        assert_eq!(
            [
                of("우유"),
                of("저장"),
                of("항목 1"),
                of("항목 2"),
                of("Save")
            ],
            ["를", "을", "을", "를", "을(를)"]
        );
    }

    #[test]
    fn a_name_in_another_script_takes_the_word_for_an_app() {
        let front = |name: &str| {
            let app = App {
                name: name.to_owned(),
                place: None,
            };
            let said = said(
                &Shows::WaitsForFront { app },
                Now::default(),
                Language::Korean,
            );
            said.second.map(|line| line.whole())
        };
        assert_eq!(front("메모").as_deref(), Some("메모를 쓰고 계셔서"));
        assert_eq!(front("Safari").as_deref(), Some("Safari 앱을 쓰고 계셔서"));
        assert_eq!(front("Shop App").as_deref(), Some("Shop App을 쓰고 계셔서"));
    }

    #[test]
    fn a_failed_try_to_turn_it_on_does_not_hide_that_off_is_not_kept() {
        let off = Shows::Off {
            is_kept: Some(false),
            stopped: None,
            did_not_turn_on: true,
        };
        let said = said(&off, Now::default(), Language::English);
        let not_kept = Phrase::NotKept.in_(Language::English);
        assert_eq!(
            said.second.map(|line| line.whole()).as_deref(),
            Some(not_kept)
        );
    }

    #[test]
    fn an_act_under_way_is_told_as_one() {
        let of = |act, on: &str, language| {
            let on = on.to_owned();
            does(&Did::UnderWay(Step { act, on }), language).whole()
        };
        let korean = Language::Korean;
        assert_eq!(of(Act::Write, "우유", korean), "Claude가 ‘우유’를 적는 중");
        let slow = |language| of(Act::Press, "Slow", language);
        assert_eq!(slow(korean), "Claude가 ‘Slow’을(를) 누르는 중");
        assert_eq!(slow(Language::English), "Claude is pressing “Slow”");
        assert_eq!(slow(Language::Japanese), "Claudeが「Slow」を押しています");
        assert_eq!(slow(Language::Chinese), "Claude 正在点按“Slow”");
    }

    #[test]
    fn where_it_does_not_fit_the_act_under_way_keeps_its_name_and_not_the_agents() {
        let slow = Did::UnderWay(Step {
            act: Act::Press,
            on: "Slow".to_owned(),
        });
        let line = does(&slow, Language::English);
        let fits = |most: usize| move |words: &str| words.chars().count() <= most;
        assert_eq!(line.cut(fits(25)), "Claude is pressing “Slow”");
        assert_eq!(line.cut(fits(24)), "Pressing “Slow”");
        assert_eq!(line.cut(fits(14)), "Pressing “Sl…”");
    }

    #[test]
    fn the_word_from_outside_is_cut_before_the_words_around_it() {
        let step = Did::Step(Step {
            act: Act::Write,
            on: "고객에게 보낼 안내".to_owned(),
        });
        let line = does(&step, Language::Korean);
        let fits = |most: usize| move |words: &str| words.chars().count() <= most;
        assert_eq!(
            line.cut(fits(100)),
            "Claude가 ‘고객에게 보낼 안내’를 적었어요"
        );
        assert_eq!(line.cut(fits(21)), "Claude가 ‘고객에게…’를 적었어요");
        assert_eq!(line.cut(fits(17)), "Claude가 ‘…’를 적었어요");
        assert_eq!(line.cut(fits(12)), "Claude가 ‘고객…");
    }

    #[test]
    fn a_long_silence_is_told_in_the_largest_unit() {
        assert_eq!(acted_ago(40, Language::English), "Last action 40s ago");
        assert_eq!(acted_ago(185, Language::Korean), "마지막 동작 3분 전");
        assert_eq!(acted_ago(7300, Language::Chinese), "上次操作在 2 小时前");
    }
}
