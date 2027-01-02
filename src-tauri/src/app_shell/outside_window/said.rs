//! What the panel beside the item or the icon says, in every language of the app. How long something lasts is a [`Length`], which the
//! panel works out anew each minute.

#[cfg(test)]
mod tests;

use super::sessions::Wish;
use super::words::Language;

const HOURS_FROM_MIN: i64 = 60;
/// To here hours stand, so that no line says "1 days".
const DAYS_FROM_HOURS: i64 = 48;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::app_shell) enum Length {
    Minutes(i64),
    Hours(i64),
    Days(i64),
}

impl Length {
    /// None under one minute, where no number stands.
    pub(in crate::app_shell) fn of_ms(lasted_ms: i64) -> Option<Self> {
        let minutes = lasted_ms / 60_000;
        let hours = minutes / 60;
        match minutes {
            ..=0 => None,
            1..HOURS_FROM_MIN => Some(Self::Minutes(minutes)),
            _ if hours < DAYS_FROM_HOURS => Some(Self::Hours(hours)),
            _ => Some(Self::Days(hours / 24)),
        }
    }

    pub(in crate::app_shell) fn words(self) -> [String; 4] {
        match self {
            Self::Minutes(n) => [
                format!("{n} min"),
                format!("{n}분"),
                format!("{n}分"),
                format!("{n} 分钟"),
            ],
            Self::Hours(n) => [
                format!("{n} h"),
                format!("{n}시간"),
                format!("{n}時間"),
                format!("{n} 小时"),
            ],
            Self::Days(n) => [
                format!("{n} days"),
                format!("{n}일"),
                format!("{n}日"),
                format!("{n} 天"),
            ],
        }
    }
}

/// For how long somebody waits, works or is idle, as far as Atlas saw it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::app_shell) enum Waited {
    /// Since before Atlas first looked.
    Unseen,
    JustNow,
    For(Length),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::app_shell) enum Said<'a> {
    Open,
    Quit,
    /// Atlas ends once no agent works.
    Leaves,
    Cancel,
    OpenSession,
    ReadAgain,
    OpenFolder,
    OpenSettings,
    OpensInWork,
    Calm,
    Scope,
    Unknown,
    UnknownBesides,
    NeverRead,
    Reading,
    NoFolder,
    NoFolderWhy,
    SwitchedOff,
    SwitchedOffWhy,
    MayWait,
    MayWaitInBackground,
    WaitsNoMore,
    /// Work shows it, so nothing says where to answer.
    Waits(Wish, Waited),
    WaitsInBackground(Wish),
    /// Of a folder outside Git, whose sessions Work does not show.
    WaitsOutsideGit(Wish, Waited),
    /// `at` is a clock time as the system writes it.
    WasWaiting(Wish, &'a str),
    Failed(Option<Length>),
    LastRead(&'a str),
    Works(usize),
    Idle(usize),
    /// These names, and so many more projects.
    AndProjects(&'a str, usize),
    /// These names of worktrees, and so many more sessions.
    AndSessions(&'a str, usize),
    Age(Waited),
    /// Atlas did it by its rule, and nobody pressed.
    ClearedBuildCache,
    /// How many whole GB the free space grew by.
    Freed(u64),
    /// None under a minute.
    Ago(Option<Length>),
    OpensResources,
}

impl Said<'_> {
    pub(in crate::app_shell) fn in_(self, language: Language) -> String {
        said_in(language, self.words())
    }

    #[expect(
        clippy::too_many_lines,
        reason = "one line for each phrase, and nothing else"
    )]
    pub(in crate::app_shell) fn words(self) -> [String; 4] {
        match self {
            Self::Open => same(["Open Atlas", "Atlas 열기", "Atlasを開く", "打开 Atlas"]),
            Self::Quit => same(["Quit", "종료", "終了", "退出"]),
            Self::Leaves => same([
                "Atlas quits when agents finish",
                "에이전트가 끝나면 Atlas가 종료돼요",
                "エージェントが終わったらAtlasを終了します",
                "智能体完成后 Atlas 会退出",
            ]),
            Self::Cancel => same(["Cancel", "취소", "キャンセル", "取消"]),
            Self::OpenSession => same(["Open", "열기", "開く", "打开"]),
            Self::ReadAgain => same(["Read again", "다시 읽기", "再読み込み", "重新读取"]),
            Self::OpenFolder => same(["Open folder", "폴더 열기", "フォルダを開く", "打开文件夹"]),
            Self::OpenSettings => same(["Open settings", "설정 열기", "設定を開く", "打开设置"]),
            Self::OpensInWork => same([
                "Opens this session in Work",
                "작업 화면에서 이 세션을 열어요",
                "作業画面でこのセッションを開く",
                "在工作页面中打开此会话",
            ]),
            Self::Calm => same([
                "No session needs you",
                "답을 기다리는 세션이 없어요",
                "確認待ちのセッションはありません",
                "没有等你决定的会话",
            ]),
            Self::Scope => same([
                "Checked only Claude Code in folders opened in Atlas",
                "Atlas에서 연 폴더의 Claude Code만 확인했어요",
                "Atlasで開いたフォルダのClaude Codeのみ確認",
                "只检查了在 Atlas 中打开过的文件夹里的 Claude Code",
            ]),
            Self::Unknown => same([
                "Cannot tell if a session waits",
                "답을 기다리는 세션이 있는지 알 수 없어요",
                "確認待ちの有無が分かりません",
                "无法知道是否有会话在等你",
            ]),
            Self::UnknownBesides => same([
                "Cannot tell if more wait",
                "답을 기다리는 세션이 더 있는지 알 수 없어요",
                "ほかの確認待ちは分かりません",
                "无法知道是否还有会话在等你",
            ]),
            Self::NeverRead => same([
                "Session list could not be read",
                "세션 목록을 읽지 못했어요",
                "セッション一覧を読めませんでした",
                "无法读取会话列表",
            ]),
            Self::Reading => same([
                "Reading the Claude Code session list",
                "Claude Code 세션 목록을 읽는 중이에요",
                "Claude Codeのセッション一覧を読み取り中",
                "正在读取 Claude Code 会话列表",
            ]),
            Self::NoFolder => same([
                "No folder opened yet",
                "아직 연 폴더가 없어요",
                "まだフォルダを開いていません",
                "还没有打开文件夹",
            ]),
            Self::NoFolderWhy => same([
                "Open one to see who waits",
                "폴더를 열면 답할 것이 보여요",
                "開くと確認待ちが分かります",
                "打开后可查看谁在等你",
            ]),
            Self::SwitchedOff => same([
                "Session status is off",
                "세션 상태가 꺼져 있어요",
                "セッションの状態はオフです",
                "会话状态已关闭",
            ]),
            Self::SwitchedOffWhy => same([
                "Turn it on to see who waits",
                "켜면 누가 기다리는지 보여 줘요",
                "オンにすると確認待ちが分かります",
                "打开后可查看谁在等你",
            ]),
            Self::MayWait => same([
                "May be waiting for you. Check its terminal or app",
                "답을 기다릴 수도 있어요. 열린 터미널이나 앱에서 확인해 주세요",
                "確認待ちかもしれません。ターミナルかアプリで確認してください",
                "可能在等你。请在终端或应用中查看",
            ]),
            Self::WaitsNoMore => same([
                "No longer waiting",
                "이제 기다리지 않아요",
                "もう待っていません",
                "已不再等你",
            ]),
            Self::Waits(wish, Waited::Unseen) => match wish {
                Wish::Leave => same([
                    "Already waiting for approval",
                    "전부터 승인을 기다려요",
                    "以前から承認待ち",
                    "之前就在等你批准",
                ]),
                Wish::Answer => same([
                    "Already waiting for an answer",
                    "전부터 답을 기다려요",
                    "以前から回答待ち",
                    "之前就在等你回答",
                ]),
            },
            Self::Waits(wish, Waited::JustNow) => match wish {
                Wish::Leave => same([
                    "Just started waiting for approval",
                    "방금부터 승인을 기다려요",
                    "今、承認待ちになりました",
                    "刚开始等你批准",
                ]),
                Wish::Answer => same([
                    "Just started waiting for an answer",
                    "방금부터 답을 기다려요",
                    "今、回答待ちになりました",
                    "刚开始等你回答",
                ]),
            },
            Self::Waits(wish, Waited::For(length)) => {
                let [en, ko, ja, zh] = length.words();
                match wish {
                    Wish::Leave => [
                        format!("Waiting {en} for approval"),
                        format!("{ko}째 승인을 기다려요"),
                        format!("{ja}前から承認待ち"),
                        format!("已等你批准 {zh}"),
                    ],
                    Wish::Answer => [
                        format!("Waiting {en} for an answer"),
                        format!("{ko}째 답을 기다려요"),
                        format!("{ja}前から回答待ち"),
                        format!("已等你回答 {zh}"),
                    ],
                }
            }
            Self::WaitsInBackground(Wish::Leave) => same([
                "Waiting for approval. Run claude agents in a terminal",
                "승인을 기다려요. 터미널에서 claude agents를 열어 주세요",
                "承認待ち。ターミナルでclaude agentsを開いてください",
                "等你批准。请在终端中打开 claude agents",
            ]),
            Self::WaitsInBackground(Wish::Answer) => same([
                "Waiting for an answer. Run claude agents in a terminal",
                "답을 기다려요. 터미널에서 claude agents를 열어 주세요",
                "回答待ち。ターミナルでclaude agentsを開いてください",
                "等你回答。请在终端中打开 claude agents",
            ]),
            Self::MayWaitInBackground => same([
                "May be waiting for you. Run claude agents",
                "답을 기다릴 수도 있어요. claude agents에서 확인해 주세요",
                "確認待ちかもしれません。claude agentsで確認してください",
                "可能在等你。请在终端中打开 claude agents",
            ]),
            Self::WaitsOutsideGit(wish, waited) => {
                let [en, ko, ja, zh] = match (waited, wish) {
                    (Waited::For(_), _) => Self::Waits(wish, waited).words(),
                    // Two sentences leave no room for more.
                    (_, Wish::Leave) => same([
                        "Waiting for approval",
                        "승인을 기다려요",
                        "承認待ち",
                        "等你批准",
                    ]),
                    (_, Wish::Answer) => same([
                        "Waiting for an answer",
                        "답을 기다려요",
                        "回答待ち",
                        "等你回答",
                    ]),
                };
                [
                    format!("{en}. Use its terminal or app"),
                    format!("{ko}. 열린 터미널이나 앱에서 답해 주세요"),
                    format!("{ja}。ターミナルかアプリで答えてください"),
                    format!("{zh}。请在终端或应用中回答"),
                ]
            }
            Self::WasWaiting(Wish::Leave, at) => [
                format!("Was waiting for approval at {at}"),
                format!("{at}에는 승인을 기다리고 있었어요"),
                format!("{at}には承認待ちでした"),
                format!("{at} 时在等你批准"),
            ],
            Self::WasWaiting(Wish::Answer, at) => [
                format!("Was waiting for an answer at {at}"),
                format!("{at}에는 답을 기다리고 있었어요"),
                format!("{at}には回答待ちでした"),
                format!("{at} 时在等你回答"),
            ],
            Self::Failed(None) => same(["Failed", "실패했어요", "失敗しました", "失败了"]),
            Self::Failed(Some(length)) => {
                let [en, ko, ja, zh] = length.words();
                [
                    format!("Failed {en} ago"),
                    format!("{ko} 전에 실패했어요"),
                    format!("{ja}前に失敗しました"),
                    format!("{zh}前失败了"),
                ]
            }
            Self::LastRead(at) => [
                format!("Session list last read at {at}"),
                format!("세션 목록을 {at}에 마지막으로 읽었어요"),
                format!("最後に一覧を読めたのは{at}です"),
                format!("会话列表上次读取于 {at}"),
            ],
            Self::Works(count) => [
                format!("{count} working"),
                format!("작업 중 {count}"),
                format!("作業中 {count}"),
                format!("工作中 {count}"),
            ],
            Self::Idle(count) => [
                format!("{count} idle"),
                format!("쉬는 중 {count}"),
                format!("待機中 {count}"),
                format!("空闲 {count}"),
            ],
            Self::AndProjects(names, more) => [
                format!(
                    "{names} and {more} more project{}",
                    if more == 1 { "" } else { "s" }
                ),
                format!("{names} 외 프로젝트 {more}개"),
                format!("{names} ほか{more}プロジェクト"),
                format!("{names}，另有 {more} 个项目"),
            ],
            Self::AndSessions(names, more) => [
                format!("{names} and {more} more"),
                format!("{names} 외 {more}개"),
                format!("{names} ほか{more}件"),
                format!("{names}，另有 {more} 个"),
            ],
            Self::Age(Waited::Unseen) => same(["earlier", "전부터", "以前から", "更早"]),
            Self::Age(Waited::JustNow) => same(["just now", "방금", "たった今", "刚刚"]),
            Self::Age(Waited::For(length)) => {
                let [en, ko, ja, zh] = length.words();
                [en, format!("{ko}째"), ja, zh]
            }
            Self::ClearedBuildCache => same([
                "Atlas cleared build cache",
                "Atlas가 빌드 캐시를 비웠어요",
                "Atlasがビルドキャッシュを削除",
                "Atlas 清除了构建缓存",
            ]),
            Self::Freed(size) => [
                format!("{size} GB freed"),
                format!("{size} GB 확보"),
                format!("{size} GB確保"),
                format!("腾出 {size} GB"),
            ],
            Self::Ago(None) => Self::Age(Waited::JustNow).words(),
            Self::Ago(Some(length)) => {
                let [en, ko, ja, zh] = length.words();
                [
                    format!("{en} ago"),
                    format!("{ko} 전"),
                    format!("{ja}前"),
                    format!("{zh}前"),
                ]
            }
            Self::OpensResources => same([
                "Opens This computer",
                "‘이 컴퓨터’ 화면을 열어요",
                "「このコンピュータ」を開く",
                "打开“这台电脑”",
            ]),
        }
    }
}

/// Names one after another, before [`Said::AndProjects`].
pub(in crate::app_shell) fn listed(names: &[&str], language: Language) -> String {
    names.join(match language {
        Language::English | Language::Korean => ", ",
        Language::Japanese | Language::Chinese => "、",
    })
}

pub(in crate::app_shell) fn said_in(
    language: Language,
    [english, korean, japanese, chinese]: [String; 4],
) -> String {
    match language {
        Language::English => english,
        Language::Korean => korean,
        Language::Japanese => japanese,
        Language::Chinese => chinese,
    }
}

pub(in crate::app_shell) fn same(words: [&str; 4]) -> [String; 4] {
    words.map(str::to_string)
}
