//! What the panel says of the agents' plans, in every language of the app.

use super::{said_in, same};
use crate::app_shell::outside_window::words::Language;
use agent_programs::plan_use::Lasts;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum OfPlan<'a> {
    Window(Lasts),
    Percent(u32),
    /// A moment as it is written.
    Resets(&'a str),
    /// The same where there is less room.
    Until(&'a str),
    NotToldYet,
    OpensAgents,
}

impl OfPlan<'_> {
    pub(in super::super) fn in_(self, language: Language) -> String {
        said_in(language, self.words())
    }

    fn words(self) -> [String; 4] {
        match self {
            Self::Window(Lasts::Hours(count)) => [
                format!("{count} {}", if count == 1 { "hour" } else { "hours" }),
                format!("{count}시간"),
                format!("{count}時間"),
                format!("{count} 小时"),
            ],
            Self::Window(Lasts::Days(count)) => [
                format!("{count} days"),
                format!("{count}일"),
                format!("{count}日間"),
                format!("{count} 天"),
            ],
            Self::Window(Lasts::Week) => same(["Weekly", "주간", "週間", "每周"]),
            Self::Window(Lasts::Untold) => same(["Used", "사용", "使用済み", "已用"]),
            Self::Percent(percent) => [percent; 4].map(|percent| format!("{percent}%")),
            Self::Resets(at) => [
                format!("resets {at}"),
                format!("{at}에 초기화"),
                format!("{at}にリセット"),
                format!("{at} 重置"),
            ],
            Self::Until(at) => [
                format!("to {at}"),
                format!("{at}까지"),
                format!("{at}まで"),
                format!("至 {at}"),
            ],
            Self::NotToldYet => same([
                "Shows once a task in Atlas answers",
                "Atlas에서 연 작업이 답하면 보여요",
                "Atlasの作業が答えると表示",
                "Atlas 中的任务回答后显示",
            ]),
            Self::OpensAgents => same([
                "Opens Agents",
                "에이전트 화면을 열어요",
                "エージェント画面を開く",
                "打开智能体页面",
            ]),
        }
    }
}
