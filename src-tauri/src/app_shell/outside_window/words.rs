//! What the menu bar says, in every language of the app. A row names its project and what the
//! session there does; `since` is a clock time, so that it stays true for as long as it stands there.

#[cfg(test)]
mod tests;

use crate::app_shell::closed_window::Kept;
pub(in crate::app_shell) use crate::app_shell::language::Language;

impl Language {
    pub(in crate::app_shell) fn of(locale: &str) -> Self {
        match locale {
            "ko" => Self::Korean,
            "ja" => Self::Japanese,
            "zh" => Self::Chinese,
            _ => Self::English,
        }
    }

    pub(in crate::app_shell) const fn tag(self) -> &'static str {
        match self {
            Self::English => "en",
            Self::Korean => "ko",
            Self::Japanese => "ja",
            Self::Chinese => "zh",
        }
    }

    /// `project: what`.
    pub(in crate::app_shell) fn row(self, project: &str, what: &str) -> String {
        match self {
            Self::English | Self::Korean => format!("{project}: {what}"),
            Self::Japanese | Self::Chinese => format!("{project}：{what}"),
        }
    }

    /// What stands after a name, by itself.
    pub(in crate::app_shell) fn sentence(self, what: &str) -> String {
        let mut letters = what.chars();
        let first = letters.next().filter(|_| self == Self::English);
        first.map_or_else(
            || what.to_owned(),
            |first| format!("{}{}", first.to_uppercase(), letters.as_str()),
        )
    }

    /// The name of the app and the state of its item, as it is read aloud.
    pub(in crate::app_shell) fn spoken(self, state: &str) -> String {
        match self {
            Self::English | Self::Korean => format!("Ontology Atlas, {state}"),
            Self::Japanese => format!("Ontology Atlas、{state}"),
            Self::Chinese => format!("Ontology Atlas，{state}"),
        }
    }
}

const ITS_PLACE: &str = "the terminal or app it runs in";
const THEIR_PLACES: &str = "the terminals or apps they run in";

/// Everything the item says. A time is written as the system writes it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::app_shell) enum Phrase<'a> {
    WaitsForLeave {
        since: Option<&'a str>,
    },
    WaitsForAnswer {
        since: Option<&'a str>,
    },
    ManyWait {
        count: usize,
    },
    /// On Moru's card, from the sixth minute on.
    StillWaitsForLeave,
    StillWaitsForAnswer,
    /// Beside the one the card names.
    MoreWait {
        count: usize,
    },
    StoppedByAnError,
    /// The names and lines of what Moru brings that is no session.
    Memory,
    Heat,
    Fans,
    FansRace,
    Disk,
    BuildCache,
    MemoryRunsOut,
    SlowedByHeat,
    DiskHasLeft {
        gigabytes: u64,
    },
    MergeStopped,
    PlanIsUsed {
        percent: u32,
    },
    PlanStartsAnew,
    ProcessorFull,
    ToCheck {
        count: u32,
    },
    ToRead {
        count: u32,
    },
    Installed,
    ClearedAlone {
        gigabytes: u64,
    },
    Open,
    Later,
    Close,
    Finished,
    /// Of a session that worked for so long.
    FinishedAfter {
        minutes: u64,
    },
    /// In place of a notice for each of them.
    ManyFinished {
        count: usize,
    },
    /// Where a session of a project that is not open in the window can be answered.
    AnswerThere {
        count: usize,
    },
    /// Of sessions that no terminal and no app holds.
    InBackground {
        count: usize,
    },
    SpokenWaits {
        count: usize,
    },
    SpokenLost,
    SpokenUnclear {
        count: usize,
    },
    SpokenFailed {
        count: usize,
    },
    SpokenWorks {
        count: usize,
    },
    SpokenReading,
    SpokenSwitchedOff,
    SpokenNoFolder,
    SpokenQuiet,
    /// Under the item, the first time the window closes.
    Stays,
    /// In a notice of Windows, the first time the window closes.
    #[cfg(windows)]
    StaysByTheClock,
    /// Under the item, as Atlas has itself opened at login by the first work of an agent.
    OpensWithMac,
    /// Under the item, as the person has Atlas end once no agent works.
    EndsWhenDone,
    /// Under the item, each time the window closes on something that runs or waits.
    GoesOn(Kept),
}

/// What is said under the item as the window closes, or nothing.
pub(in crate::app_shell) fn at_closing(
    is_first: bool,
    kept: Kept,
    language: Language,
) -> Option<String> {
    let goes_on = (kept != Kept::default()).then(|| Phrase::GoesOn(kept).say(language));
    let stays = is_first.then(|| Phrase::Stays.say(language));
    let said: Vec<String> = goes_on.into_iter().chain(stays).collect();
    (!said.is_empty()).then(|| said.join("\n\n"))
}

impl Phrase<'_> {
    pub(in crate::app_shell) fn say(self, language: Language) -> String {
        let [english, korean, japanese, chinese] = self.words();
        match language {
            Language::English => english,
            Language::Korean => korean,
            Language::Japanese => japanese,
            Language::Chinese => chinese,
        }
    }

    #[expect(
        clippy::too_many_lines,
        reason = "one line for each phrase, and nothing else"
    )]
    fn words(self) -> [String; 4] {
        match self {
            Self::WaitsForLeave { since: Some(at) } => [
                format!("waiting for approval since {at}"),
                format!("승인을 기다려요 ({at}부터)"),
                format!("{at}から承認を待っています"),
                format!("从 {at} 起等你批准"),
            ],
            Self::WaitsForLeave { since: None } => same([
                "waiting for approval",
                "승인을 기다려요",
                "承認を待っています",
                "等你批准",
            ]),
            Self::WaitsForAnswer { since: Some(at) } => [
                format!("waiting for an answer since {at}"),
                format!("답을 기다려요 ({at}부터)"),
                format!("{at}から回答を待っています"),
                format!("从 {at} 起等你回答"),
            ],
            Self::WaitsForAnswer { since: None } => same([
                "waiting for an answer",
                "답을 기다려요",
                "回答を待っています",
                "等你回答",
            ]),
            Self::ManyWait { count } => [
                format!("{count} sessions waiting for you"),
                format!("세션 {count}개가 나를 기다려요"),
                format!("確認待ちのセッション{count}件"),
                format!("{count} 个会话在等你"),
            ],
            Self::StillWaitsForLeave => same([
                "waiting for approval for over 5 minutes",
                "5분 넘게 승인을 기다려요",
                "5分以上承認を待っています",
                "等你批准已超过 5 分钟",
            ]),
            Self::StillWaitsForAnswer => same([
                "waiting for an answer for over 5 minutes",
                "5분 넘게 답을 기다려요",
                "5分以上回答を待っています",
                "等你回答已超过 5 分钟",
            ]),
            Self::MoreWait { count } => [
                format!("{count} more"),
                format!("{count}개 더"),
                format!("ほか{count}件"),
                format!("另有 {count} 个"),
            ],
            Self::StoppedByAnError => same([
                "Stopped by an error",
                "오류가 나서 멈췄어요",
                "エラーで止まりました",
                "因出错而停止",
            ]),
            Self::Memory => same(["Memory", "메모리", "メモリ", "内存"]),
            Self::Heat => same(["Heat", "열", "発熱", "发热"]),
            Self::Fans => same(["Fans", "팬", "ファン", "风扇"]),
            Self::FansRace => same([
                "Near their top speed",
                "거의 최고 속도로 돌고 있어요",
                "ほぼ最高速度で回っています",
                "接近最高转速",
            ]),
            Self::Disk => same(["Disk", "디스크", "ディスク", "磁盘"]),
            Self::BuildCache => same(["Build cache", "빌드 캐시", "ビルドキャッシュ", "构建缓存"]),
            Self::MemoryRunsOut => same([
                "Running out, so apps get slow",
                "부족해서 앱이 느려질 수 있어요",
                "不足し、アプリが遅くなります",
                "不足，应用可能会变慢",
            ]),
            Self::SlowedByHeat => same([
                "macOS is slowing this Mac down",
                "뜨거워서 Mac이 느려졌어요",
                "熱でMacが遅くなっています",
                "Mac 因过热而变慢",
            ]),
            Self::DiskHasLeft { gigabytes } => [
                format!("Only {gigabytes} GB left"),
                format!("{gigabytes}GB밖에 안 남았어요"),
                format!("残り{gigabytes} GBです"),
                format!("仅剩 {gigabytes} GB"),
            ],
            Self::MergeStopped => same([
                "Merge stopped by a conflict",
                "충돌이 나서 merge가 멈췄어요",
                "競合でマージが止まっています",
                "合并因冲突而停止",
            ]),
            Self::PlanIsUsed { percent } => [
                format!("{percent}% of a plan limit used"),
                format!("사용 한도를 {percent}% 썼어요"),
                format!("使用上限の{percent}%を使いました"),
                format!("已用用量上限的 {percent}%"),
            ],
            Self::PlanStartsAnew => same([
                "The plan limit has reset",
                "사용 한도가 새로 시작됐어요",
                "使用上限がリセットされました",
                "用量上限已重置",
            ]),
            Self::ProcessorFull => same([
                "Full for 10 minutes",
                "10분째 가득 차 있어요",
                "10分間フル稼働しています",
                "已满载 10 分钟",
            ]),
            Self::ToCheck { count } => [
                format!("{count} to look at again"),
                format!("다시 볼 것이 {count}개 있어요"),
                format!("見直すものが{count}件あります"),
                format!("有 {count} 项需要复查"),
            ],
            Self::ToRead { count } => [
                format!("Wrote {count} for you to read"),
                format!("읽어 볼 문서를 {count}개 썼어요"),
                format!("読む文書を{count}件書きました"),
                format!("写好了 {count} 篇待读文档"),
            ],
            Self::Installed => same([
                "Installed. Restart to use it",
                "설치했어요. 다시 시작하면 적용돼요",
                "インストール済み。再起動で使えます",
                "已安装，重新启动后生效",
            ]),
            Self::ClearedAlone { gigabytes } => [
                format!("Cleared {gigabytes} GB by itself"),
                format!("{gigabytes}GB를 알아서 비웠어요"),
                format!("{gigabytes} GBを自動で消去しました"),
                format!("已自动清理 {gigabytes} GB"),
            ],
            Self::Open => same(["Open", "열어 보기", "開く", "打开"]),
            Self::Later => same(["Later", "나중에", "あとで", "稍后"]),
            Self::Close => same(["Close", "닫기", "閉じる", "关闭"]),
            Self::Finished => same(["finished", "끝났어요", "終わりました", "已完成"]),
            Self::FinishedAfter { minutes } => {
                let (hours, minutes) = (minutes / 60, minutes % 60);
                match (hours, minutes) {
                    (0, _) => [
                        format!("finished after {minutes} min"),
                        format!("{minutes}분 만에 끝났어요"),
                        format!("{minutes}分で終わりました"),
                        format!("用时 {minutes} 分钟，已完成"),
                    ],
                    _ => [
                        format!("finished after {hours} h {minutes} min"),
                        format!("{hours}시간 {minutes}분 만에 끝났어요"),
                        format!("{hours}時間{minutes}分で終わりました"),
                        format!("用时 {hours} 小时 {minutes} 分钟，已完成"),
                    ],
                }
            }
            Self::ManyFinished { count } => [
                format!("{count} agents finished"),
                format!("에이전트 {count}개가 일을 끝냈어요"),
                format!("{count}件のエージェントが終わりました"),
                format!("{count} 个智能体已完成"),
            ],
            Self::AnswerThere { count } => [
                format!("Answer in {}", of(count, ITS_PLACE, THEIR_PLACES)),
                "세션이 열린 터미널이나 앱에서 답해 주세요".into(),
                "セッションを開いているターミナルかアプリで答えてください".into(),
                "请在运行会话的终端或应用中回答".into(),
            ],
            Self::InBackground { count } => [
                format!(
                    "{} in the background: open claude agents in a terminal",
                    of(count, "Runs", "They run")
                ),
                "백그라운드 세션이에요. 터미널에서 claude agents를 열어 주세요".into(),
                "バックグラウンドのセッションです。ターミナルでclaude agentsを開いてください"
                    .into(),
                "这是后台会话，请在终端中打开 claude agents".into(),
            ],
            Self::SpokenWaits { count } => [
                format!(
                    "{count} {} you",
                    of(count, "session needs", "sessions need")
                ),
                format!("답을 기다리는 세션 {count}개"),
                format!("確認待ちのセッション{count}件"),
                format!("{count} 个会话等你决定"),
            ],
            Self::SpokenLost => same([
                "cannot tell whether a session waits",
                "답을 기다리는 세션이 있는지 알 수 없음",
                "確認待ちがあるか不明",
                "无法知道是否有会话在等你",
            ]),
            Self::SpokenUnclear { count } => [
                format!(
                    "{count} {} may be waiting for you",
                    of(count, "session", "sessions")
                ),
                format!("나를 기다릴 수도 있는 세션 {count}개"),
                format!("確認待ちかもしれないセッション{count}件"),
                format!("{count} 个会话可能在等你"),
            ],
            Self::SpokenFailed { count } => [
                format!("{count} {} failed", of(count, "session", "sessions")),
                format!("실패한 세션 {count}개"),
                format!("失敗したセッション{count}件"),
                format!("{count} 个会话失败了"),
            ],
            Self::SpokenWorks { count } => [
                format!("{count} {} working", of(count, "session", "sessions")),
                format!("작업 중인 세션 {count}개"),
                format!("作業中のセッション{count}件"),
                format!("{count} 个会话工作中"),
            ],
            Self::SpokenReading => same([
                "reading sessions",
                "세션을 읽는 중",
                "セッションを読み取り中",
                "正在读取会话",
            ]),
            Self::SpokenSwitchedOff => same([
                "session status off",
                "세션 상태 꺼짐",
                "セッションの状態はオフ",
                "会话状态已关闭",
            ]),
            Self::SpokenNoFolder => same([
                "no folder opened yet",
                "아직 연 폴더 없음",
                "まだフォルダを開いていません",
                "还没有打开文件夹",
            ]),
            Self::Stays => same([
                "Atlas stays here when you close its window, and shows when a session needs you. To quit it, click the compass, then Quit. Settings › General changes this.",
                "창을 닫아도 Atlas는 여기 남아, 답을 기다리는 세션이 있으면 알려 줘요. 끝내려면 나침반을 누르고 종료를 누르세요. 설정 › 일반에서 바꿀 수 있어요.",
                "ウィンドウを閉じてもAtlasはここに残り、確認待ちをお知らせします。終了するには、コンパスをクリックして「終了」を押してください。設定 › 一般で変更できます。",
                "关闭窗口后，Atlas 会留在这里，并在有会话等你决定时告诉你。要退出，请点按指南针，再按“退出”；也可以在 设置 › 通用 中更改。",
            ]),
            #[cfg(windows)]
            Self::StaysByTheClock => same([
                "Atlas is still running, and shows when a task needs you. Moru is beside the clock, maybe under the arrow: click him to open or quit Atlas. Settings › General changes this.",
                "Atlas는 계속 켜져 있고, 답을 기다리는 작업이 있으면 알려 줘요. 시계 옆 모루를 누르면 열거나 종료할 수 있어요. 안 보이면 화살표를 눌러 보세요. 설정 › 일반에서 바꿀 수 있어요.",
                "Atlasは動き続け、確認待ちの作業をお知らせします。時計の横のモルをクリックすると、開いたり終了したりできます。見当たらなければ矢印を押してください。設定 › 一般で変更できます。",
                "Atlas 仍在运行，有任务等你决定时会告诉你。点按时钟旁的 Moru 可以打开或退出；看不到时请点按箭头。也可以在 设置 › 通用 中更改。",
            ]),
            Self::OpensWithMac => same([
                "Atlas now opens here when you log in to this Mac, with no window, so you see when an agent needs you. Turn it off in Settings › General.",
                "이제 Mac을 켜고 로그인하면 Atlas가 창 없이 여기에 열려서, 에이전트가 기다리면 알려 줘요. 설정 › 일반에서 끌 수 있어요.",
                "これからはMacにログインすると、Atlasがウィンドウなしでここに開き、エージェントの確認待ちをお知らせします。設定 › 一般でオフにできます。",
                "以后登录这台 Mac 时，Atlas 会在这里打开，不显示窗口，并在智能体等你决定时告诉你。可在 设置 › 通用 中关闭。",
            ]),
            Self::EndsWhenDone => same([
                "Atlas quits once no agent in it works or needs you. To keep it open, open its window, or click the compass, then Cancel.",
                "Atlas에서 일하거나 답을 기다리는 에이전트가 없으면 종료돼요. 계속 켜 두려면 창을 열거나, 나침반을 누르고 취소를 누르세요.",
                "Atlasで作業中や確認待ちのエージェントがなくなると終了します。開いたままにするには、ウィンドウを開くか、コンパスをクリックして「キャンセル」を押してください。",
                "Atlas 中没有智能体在工作或等你决定时就会退出。要让它继续运行，请打开窗口，或点按指南针，再按“取消”。",
            ]),
            Self::GoesOn(kept) => goes_on(kept),
            Self::SpokenQuiet => same([
                "no session needs you",
                "답을 기다리는 세션 없음",
                "確認待ちのセッションなし",
                "没有等你决定的会话",
            ]),
        }
    }
}

fn goes_on(kept: Kept) -> [String; 4] {
    let Kept {
        terminals, chats, ..
    } = kept;
    let keep = of(terminals + chats, "keeps", "keep");
    [
        said(
            kept,
            format!("{terminals} {}", of(terminals, "terminal", "terminals")),
            format!("{chats} {}", of(chats, "chat", "chats")),
            |a, b| format!("{a} and {b}"),
            |all| format!("{all} {keep} running."),
            "Text you did not save or send waits here until you quit.",
        ),
        said(
            kept,
            format!("터미널 {terminals}개"),
            format!("대화 {chats}개"),
            |a, b| format!("{a}와 {b}"),
            |all| format!("{all}가 계속 돌고 있어요."),
            "저장하거나 보내지 않은 글은 종료할 때까지 남아 있어요.",
        ),
        said(
            kept,
            format!("ターミナル{terminals}個"),
            format!("会話{chats}件"),
            |a, b| format!("{a}と{b}"),
            |all| format!("{all}が動き続けています。"),
            "保存も送信もしていない文章は、終了するまで残ります。",
        ),
        said(
            kept,
            format!("{terminals} 个终端"),
            format!("{chats} 个对话"),
            |a, b| format!("{a}和 {b}"),
            |all| format!("{all}仍在运行。"),
            "未保存或未发送的文字会保留到你退出为止。",
        ),
    ]
}

fn said(
    kept: Kept,
    terminals: String,
    chats: String,
    both: impl Fn(&str, &str) -> String,
    runs: impl Fn(&str) -> String,
    waits: &str,
) -> String {
    let running = match (kept.terminals, kept.chats) {
        (0, 0) => None,
        (_, 0) => Some(runs(&terminals)),
        (0, _) => Some(runs(&chats)),
        _ => Some(runs(&both(&terminals, &chats))),
    };
    let waits = kept.words.then(|| waits.to_string());
    let lines: Vec<String> = running.into_iter().chain(waits).collect();
    lines.join("\n")
}

fn same(words: [&str; 4]) -> [String; 4] {
    words.map(str::to_string)
}

const fn of(count: usize, one: &'static str, many: &'static str) -> &'static str {
    if count == 1 { one } else { many }
}
