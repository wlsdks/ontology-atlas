//! What the menu bar says, in every language of the app. A row names its project and what the
//! session there does; `since` is a clock time, so that it stays true while the menu stands open.

#[cfg(test)]
mod tests;

use crate::app_shell::closed_window::Kept;

/// The languages of the app, in the order in which each phrase gives its words.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Language {
    English,
    Korean,
    Japanese,
    Chinese,
}

impl Language {
    pub(super) fn of(locale: &str) -> Self {
        match locale {
            "ko" => Self::Korean,
            "ja" => Self::Japanese,
            "zh" => Self::Chinese,
            _ => Self::English,
        }
    }

    /// `project: what`.
    pub(super) fn row(self, project: &str, what: &str) -> String {
        match self {
            Self::English | Self::Korean => format!("{project}: {what}"),
            Self::Japanese | Self::Chinese => format!("{project}：{what}"),
        }
    }

    /// The name of the app and the state of its item, as it is read aloud.
    pub(super) fn spoken(self, state: &str) -> String {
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
pub(super) enum Phrase<'a> {
    Open,
    Quit,
    NoFolder,
    Reading,
    SwitchedOff,
    Calm,
    Scope,
    WaitsForLeave {
        since: Option<&'a str>,
    },
    WaitsForAnswer {
        since: Option<&'a str>,
    },
    ManyWait {
        count: usize,
    },
    Unknown,
    UnknownBesides,
    LastRead {
        at: &'a str,
    },
    NeverRead,
    WasWaiting {
        at: &'a str,
    },
    MayWait,
    Failed {
        at: Option<&'a str>,
    },
    ManyFailed {
        count: usize,
    },
    Works {
        since: Option<&'a str>,
    },
    ManyWork {
        count: usize,
    },
    IdleProjects {
        count: usize,
    },
    /// Of an idle project in the list of those.
    Since {
        at: &'a str,
    },
    Idle {
        since: Option<&'a str>,
    },
    MoreProjects {
        count: usize,
    },
    /// Where a session of a project that is not open in the window can be answered.
    AnswerThere {
        count: usize,
    },
    SeeThere {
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
    /// Under the item, as Atlas has itself opened at login by the first work of an agent.
    OpensWithMac,
    /// Under the item, as the person has Atlas end once no agent works.
    EndsWhenDone,
    /// The menu's way back from that.
    StayAfterAll,
    /// Under the item, each time the window closes on something that runs or waits.
    GoesOn(Kept),
}

/// What is said under the item as the window closes, or nothing.
pub(super) fn at_closing(is_first: bool, kept: Kept, language: Language) -> Option<String> {
    let goes_on = (kept != Kept::default()).then(|| Phrase::GoesOn(kept).say(language));
    let stays = is_first.then(|| Phrase::Stays.say(language));
    let said: Vec<String> = goes_on.into_iter().chain(stays).collect();
    (!said.is_empty()).then(|| said.join("\n\n"))
}

impl Phrase<'_> {
    pub(super) fn say(self, language: Language) -> String {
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
            Self::Open => same([
                "Open Ontology Atlas",
                "Ontology Atlas 열기",
                "Ontology Atlasを開く",
                "打开 Ontology Atlas",
            ]),
            Self::Quit => same([
                "Quit Ontology Atlas",
                "Ontology Atlas 종료",
                "Ontology Atlasを終了",
                "退出 Ontology Atlas",
            ]),
            Self::NoFolder => same([
                "Open a folder to see what needs you",
                "폴더를 열면 내 차례가 보여요",
                "フォルダーを開くと、確認するものが表示されます",
                "打开一个文件夹，查看等你决定的事",
            ]),
            Self::Reading => same([
                "Reading Claude Code's session list…",
                "Claude Code 세션 목록을 읽는 중이에요",
                "Claude Codeのセッション一覧を読み取り中",
                "正在读取 Claude Code 会话列表",
            ]),
            Self::SwitchedOff => same([
                "Turn on session status to see what needs you…",
                "세션 상태를 켜고 내 차례 보기…",
                "セッション状態をオンにして確認待ちを見る…",
                "打开会话状态，查看等你决定的事…",
            ]),
            Self::Calm => same([
                "No session needs you",
                "내 차례인 세션이 없어요",
                "確認待ちのセッションはありません",
                "没有等你决定的会话",
            ]),
            Self::Scope => same([
                "Checked: Claude Code in folders opened in Atlas",
                "Atlas에서 연 폴더의 Claude Code만 확인했어요",
                "Atlasで開いたフォルダーのClaude Codeだけを確認しました",
                "只检查了在 Atlas 中打开过的文件夹里的 Claude Code",
            ]),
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
            Self::Unknown => same([
                "Atlas cannot tell whether a session waits for you",
                "나를 기다리는 세션이 있는지 알 수 없어요",
                "確認待ちのセッションがあるか分かりません",
                "无法知道是否有会话在等你",
            ]),
            Self::UnknownBesides => same([
                "Atlas cannot tell whether another session waits for you",
                "나를 기다리는 세션이 더 있는지 알 수 없어요",
                "ほかに確認待ちのセッションがあるか分かりません",
                "无法知道是否还有会话在等你",
            ]),
            Self::LastRead { at } => [
                format!("A Claude Code session list was last read at {at}"),
                format!("Claude Code 세션 목록을 {at}에 마지막으로 읽었어요"),
                format!("Claude Codeのセッション一覧を最後に読めたのは{at}です"),
                format!("Claude Code 会话列表上次读取于 {at}"),
            ],
            Self::NeverRead => same([
                "A Claude Code session list could not be read",
                "Claude Code 세션 목록을 읽지 못했어요",
                "Claude Codeのセッション一覧を読めませんでした",
                "无法读取 Claude Code 会话列表",
            ]),
            Self::WasWaiting { at } => [
                format!("was waiting for you at {at}"),
                format!("{at}에는 나를 기다리고 있었어요"),
                format!("{at}の時点では確認待ちでした"),
                format!("{at} 时在等你"),
            ],
            Self::MayWait => same([
                "may be waiting for you",
                "나를 기다리고 있을 수도 있어요",
                "確認待ちかもしれません",
                "可能在等你",
            ]),
            Self::Failed { at: Some(at) } => [
                format!("failed at {at}"),
                format!("실패했어요 ({at})"),
                format!("{at}に失敗しました"),
                format!("{at} 失败了"),
            ],
            Self::Failed { at: None } => same(["failed", "실패했어요", "失敗しました", "失败了"]),
            Self::ManyFailed { count } => [
                format!("{count} sessions failed"),
                format!("세션 {count}개가 실패했어요"),
                format!("セッション{count}件が失敗しました"),
                format!("{count} 个会话失败了"),
            ],
            Self::Works { since: Some(at) } => [
                format!("working since {at}"),
                format!("작업 중이에요 ({at}부터)"),
                format!("{at}から作業中"),
                format!("从 {at} 起工作中"),
            ],
            Self::Works { since: None } => same(["working", "작업 중이에요", "作業中", "工作中"]),
            Self::ManyWork { count } => [
                format!("{count} sessions working"),
                format!("세션 {count}개가 작업 중이에요"),
                format!("セッション{count}件が作業中"),
                format!("{count} 个会话工作中"),
            ],
            Self::IdleProjects { count } => [
                format!(
                    "{count} {} finished or idle",
                    of(count, "project", "projects")
                ),
                format!("끝났거나 쉬는 중인 프로젝트 {count}개"),
                format!("終了または待機中のプロジェクト{count}件"),
                format!("{count} 个项目已完成或空闲"),
            ],
            Self::Since { at } => [
                format!("since {at}"),
                format!("{at}부터"),
                format!("{at}から"),
                format!("从 {at} 起"),
            ],
            Self::Idle { since: Some(at) } => [
                format!("finished or idle since {at}"),
                format!("끝났거나 쉬는 중이에요 ({at}부터)"),
                format!("{at}から終了または待機中"),
                format!("从 {at} 起已完成或空闲"),
            ],
            Self::Idle { since: None } => same([
                "finished or idle",
                "끝났거나 쉬는 중이에요",
                "終了または待機中",
                "已完成或空闲",
            ]),
            Self::MoreProjects { count } => [
                format!("{count} more {}", of(count, "project", "projects")),
                format!("프로젝트 {count}개 더"),
                format!("ほか{count}件のプロジェクト"),
                format!("另外 {count} 个项目"),
            ],
            Self::AnswerThere { count } => [
                format!("Answer in {}", of(count, ITS_PLACE, THEIR_PLACES)),
                "세션이 열린 터미널이나 앱에서 답해 주세요".into(),
                "セッションを開いているターミナルかアプリで答えてください".into(),
                "请在运行会话的终端或应用中回答".into(),
            ],
            Self::SeeThere { count } => [
                format!(
                    "Check {} in {}",
                    of(count, "it", "them"),
                    of(count, ITS_PLACE, THEIR_PLACES)
                ),
                "세션이 열린 터미널이나 앱에서 확인해 주세요".into(),
                "セッションを開いているターミナルかアプリで確認してください".into(),
                "请在运行会话的终端或应用中查看".into(),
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
                format!("내 차례인 세션 {count}개"),
                format!("確認待ちのセッション{count}件"),
                format!("{count} 个会话等你决定"),
            ],
            Self::SpokenLost => same([
                "cannot tell whether a session waits",
                "나를 기다리는 세션이 있는지 알 수 없음",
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
                "no folder open",
                "열린 폴더 없음",
                "開いているフォルダーなし",
                "没有打开的文件夹",
            ]),
            Self::Stays => same([
                "Atlas stays here when you close its window, and shows when a session needs you. Quit it from this menu, or choose otherwise in Settings › General.",
                "창을 닫아도 Atlas는 여기 남아 내 차례를 알려 줘요. 끝내려면 이 메뉴에서 종료를 누르세요. 설정 › 일반에서 바꿀 수 있어요.",
                "ウィンドウを閉じてもAtlasはここに残り、確認待ちをお知らせします。終了するにはこのメニューから選んでください。設定 › 一般で変更できます。",
                "关闭窗口后，Atlas 会留在这里，并在有会话等你决定时告诉你。要退出，请使用此菜单；也可以在 设置 › 通用 中更改。",
            ]),
            Self::OpensWithMac => same([
                "Atlas now opens here when you log in to this Mac, with no window, so you see when an agent needs you. Turn it off in Settings › General.",
                "이제 Mac을 켜고 로그인하면 Atlas가 창 없이 여기에 열려서, 에이전트가 기다리면 알려 줘요. 설정 › 일반에서 끌 수 있어요.",
                "これからはMacにログインすると、Atlasがウィンドウなしでここに開き、エージェントの確認待ちをお知らせします。設定 › 一般でオフにできます。",
                "以后登录这台 Mac 时，Atlas 会在这里打开，不显示窗口，并在智能体等你决定时告诉你。可在 设置 › 通用 中关闭。",
            ]),
            Self::EndsWhenDone => same([
                "Atlas quits once no agent in it works or needs you. To keep it open, open its window or use this menu.",
                "Atlas에서 일하거나 답을 기다리는 에이전트가 없으면 종료돼요. 계속 켜 두려면 창을 열거나 이 메뉴에서 취소하세요.",
                "Atlasで作業中や確認待ちのエージェントがなくなると終了します。開いたままにするには、ウィンドウを開くか、このメニューで取り消してください。",
                "Atlas 中没有智能体在工作或等你决定时就会退出。要让它继续运行，请打开窗口或使用此菜单取消。",
            ]),
            Self::StayAfterAll => same([
                "Quits when agents finish. Cancel",
                "에이전트가 끝나면 종료돼요. 취소",
                "エージェントが終わったら終了します。取り消す",
                "智能体完成后退出。取消",
            ]),
            Self::GoesOn(kept) => goes_on(kept),
            Self::SpokenQuiet => same([
                "no session needs you",
                "내 차례인 세션 없음",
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
